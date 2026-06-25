import routes from 'pages-generated'
import { setupLayouts } from 'virtual:generated-layouts'
import { createRouter, createWebHashHistory } from 'vue-router'
import { getMe } from '@/api/admin'
import { abortPendingGets } from '@/api/request'
import { DISABLED_PATHS } from '@/config/disabledPages'
import { menuMeta } from '@/router/menu'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePermissionStore } from '@/stores/usePermissionStore'

// 建立 path → permission key 的反查表
const pathToPermission = Object.fromEntries(
  Object.entries(menuMeta)
    .filter(([, meta]) => meta.path && meta.path !== '/')
    .map(([key, meta]) => [meta.path, meta.permission || key]),
)

// Store 快取：首次 import 後不再重複載入
let _authStore = null
let _permStore = null

async function getAuthStore() {
  if (!_authStore) {
    const { useAuthStore } = await import('@/stores/useAuthStore')
    _authStore = useAuthStore()
  }
  return _authStore
}

async function getPermStore() {
  if (!_permStore) {
    const { usePermissionStore } = await import('@/stores/usePermissionStore')
    _permStore = usePermissionStore()
  }
  return _permStore
}

// ===== Chunk 載入失敗自救（部署後舊 SPA 抓新版 hash chunk → 404） =====
// _pendingTarget：vite:preloadError 拿不到 to.fullPath，用模組層級狀態接力
let _pendingTarget = null
const RELOAD_COUNT_KEY = 'calitor_chunk_reload_count'
const RELOAD_TARGET_KEY = 'calitor_chunk_reload_target'
const MAX_RELOADS = 2 // 連續 reload 上限，避免真壞掉時無限循環
let _reloading = false

function isChunkLoadError(err) {
  const msg = String(err?.message || err)
  return /Failed to fetch dynamically imported module/i.test(msg)
    || /Importing a module script failed/i.test(msg)
    || /error loading dynamically imported module/i.test(msg)
    || /Unable to preload CSS/i.test(msg)
}

function safeReload(targetPath) {
  if (_reloading) return
  // 沒有明確 target 不要盲目 reload —— vue-router 失敗時會把 hash 從 #/B revert 回 #/A,
  // 此時 reload 會把使用者鎖在 A,還不如不要 reload,讓使用者自己再點一次
  if (!targetPath) {
    console.warn('[chunk-recovery] safeReload skipped: no target', { currentHash: location.hash })
    return
  }
  const count = Number(sessionStorage.getItem(RELOAD_COUNT_KEY) || 0)
  if (count >= MAX_RELOADS) {
    // 連續 reload 已達上限仍失敗 → 真壞掉，提示使用者
    console.error('[chunk-recovery] reload limit reached', { count, target: targetPath, currentHash: location.hash })
    if (typeof ElMessage !== 'undefined') {
      ElMessage.error('頁面載入失敗，請重新整理')
    }
    // 至少把 URL 對齊目標,讓使用者自行 F5 時不會卡在 A
    try {
      history.replaceState(null, '', `${location.pathname}${location.search}#${targetPath}`)
    } catch (e) {
      console.error('[chunk-recovery] history.replaceState failed', e)
    }
    // 解鎖 counter,讓使用者點別頁時不再被前一輪計數卡住
    sessionStorage.removeItem(RELOAD_COUNT_KEY)
    return
  }
  _reloading = true
  sessionStorage.setItem(RELOAD_COUNT_KEY, String(count + 1))
  sessionStorage.setItem(RELOAD_TARGET_KEY, targetPath)

  console.warn('[chunk-recovery] reloading', { attempt: count + 1, target: targetPath, currentHash: location.hash })

  // setTimeout 延後到下一個 tick，讓 vue-router navigation 失敗時的 hash revert
  // 先完成。再用 history.replaceState 把 URL 直接設到目標（不觸發 hashchange，
  // 避免跟 vue-router 監聽器互動），然後 reload。雙保險：sessionStorage 也記著，
  // 真的 race 輸了，beforeEach 從 sessionStorage 補導也能撈回來。
  setTimeout(() => {
    try {
      history.replaceState(null, '', `${location.pathname}${location.search}#${targetPath}`)
    } catch (e) {
      console.error('[chunk-recovery] history.replaceState failed', e)
    }
    location.reload()
  }, 0)
}

export function setupRouter() {
  const router = createRouter({
    history: createWebHashHistory(import.meta.env.BASE_URL),
    routes: setupLayouts(routes),
  })

  router.beforeEach(async (to, from) => {
    _pendingTarget = to.fullPath

    // 路由真的要切了 → 上一頁未完成的 GET 一律 abort,避免慢回應浪費資源/蓋到新頁
    if (from.fullPath !== to.fullPath) {
      abortPendingGets()
    }

    // 從 chunk error reload 回來：補導去使用者原本要去的頁面。
    // 不在這裡 remove RELOAD_TARGET，改在 afterEach 命中目標時才 remove，
    // 避免「reload 到 from → 第一次 redirect 又失敗 → RELOAD_TARGET 已沒 → 永遠回不去」。
    const reloadTarget = sessionStorage.getItem(RELOAD_TARGET_KEY)
    if (reloadTarget && to.fullPath !== reloadTarget) {
      console.warn('[chunk-recovery] redirecting', { from: to.fullPath, target: reloadTarget })
      return reloadTarget
    }

    const token = localStorage.getItem('token')

    // 前往登入頁：已登入則重導首頁
    if (to.path === '/login') {
      if (token) return '/'
      return true
    }

    // 其他頁面：未登入則重導登入頁
    if (!token) {
      return '/login'
    }

    // 已登入但 store 無 user info：呼叫 /me
    const authStore = await getAuthStore()
    if (!authStore.user) {
      try {
        const res = await getMe()
        authStore.setUserInfo(res.Data)
      } catch {
        authStore.logout()
        return '/login'
      }
    }

    if (DISABLED_PATHS.has(to.path)) {
      return '/'
    }

    // 檢查路由權限：根據 path 反查 permission key
    const permKey = pathToPermission[to.path]
    if (permKey) {
      const permissionStore = await getPermStore()
      if (!permissionStore.hasPermission(permKey)) {
        ElMessage.warning('您沒有權限存取此頁面')
        return '/'
      }
    }

    return true
  })

  router.afterEach((to) => {
    // 任何 navigation 成功 → SPA 處於健康狀態 → 重置 reload counter，
    // 後續再遇到 chunk error 可以重新自救一次
    sessionStorage.removeItem(RELOAD_COUNT_KEY)
    // 命中 reload 目標 → 清掉，回到正常狀態
    const reloadTarget = sessionStorage.getItem(RELOAD_TARGET_KEY)
    if (reloadTarget && to.fullPath === reloadTarget) {
      sessionStorage.removeItem(RELOAD_TARGET_KEY)
    }
    // _pendingTarget 故意不清:
    // vite:preloadError 有時候會在 navigation 結束後才異步觸發,
    // 清掉會讓 listener 拿到 null target → safeReload 跳過 → 救援失效。
    // 留著最後一次成功的目標只是多佔個字串,沒副作用。
  })

  router.onError((err, to) => {
    if (isChunkLoadError(err)) {
      const target = to?.fullPath || _pendingTarget
      console.warn('[chunk-recovery] router.onError caught chunk error', { to: to?.fullPath, pendingTarget: _pendingTarget, target, msg: String(err?.message || err) })
      safeReload(target)
    }
  })

  // Vite 6+ 在 modulepreload 失敗時 dispatch 的官方事件。
  // 不 preventDefault：讓 vue-router 也收到 error 跑 router.onError，雙保險，
  // 避免 preload 跟正式 import 之間有時序差導致只觸發其中一個。
  if (typeof window !== 'undefined') {
    window.addEventListener('vite:preloadError', () => {
      console.warn('[chunk-recovery] vite:preloadError', { pendingTarget: _pendingTarget })
      safeReload(_pendingTarget)
    })
  }

  return router
}

export default setupRouter
