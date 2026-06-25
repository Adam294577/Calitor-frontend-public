import axios from 'axios'
import { isTokenExpired } from '@/utils/jwt'

const request = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8002',
  timeout: 30000,
})

// stall-retry：對抗 client↔origin 路徑間歇性退化的 TCP（例如下載卡到 0.36 KB/s）。
// 偵測到 GET 下載速率長時間極低就 abort 重打，多半新連線會走別條路徑而恢復。
const STALL_THRESHOLD_BPS = 1024 // 1 KB/s 以下視為 stall
const STALL_GRACE_MS = 30000 // 連續 30 秒內無進度才判 stall
const STALL_WATCHDOG_INTERVAL_MS = 1000 // 每秒檢查一次
const STALL_MIN_ELAPSED_MS = 1500 // 太早判太嚴格，至少要請求過 1.5 秒
const MAX_STALL_RETRIES = 1 // 最多重試一次

// 跨頁 abort：路由切換時把上一頁未完成的 GET 一律取消，避免慢回應浪費資源/蓋到新頁。
// POST/PUT/DELETE 一律保留 (使用者 intent，不該被頁面切換中斷)。
const inFlightGetControllers = new Set()

export function abortPendingGets() {
  for (const ctrl of inFlightGetControllers) {
    try {
      // 標記為「路由切換」abort，response interceptor 不會把它誤判為 stall 重試
      ctrl.__routeAbort = true
      ctrl.abort()
    } catch {
      /* ignore */
    }
  }
  inFlightGetControllers.clear()
}

function startStallWatchdog(config) {
  const ctrl = config.__abortController
  if (!ctrl) return
  config.__stallStartAt = Date.now()
  config.__stallLastProgressAt = Date.now()
  config.__stallLastLoaded = 0
  config.onDownloadProgress = (e) => {
    config.__stallLastProgressAt = Date.now()
    config.__stallLastLoaded = e.loaded || 0
  }
  config.__stallTimer = setInterval(() => {
    const now = Date.now()
    const elapsed = now - config.__stallStartAt
    if (elapsed < STALL_MIN_ELAPSED_MS) return
    const sinceProgress = now - config.__stallLastProgressAt
    if (sinceProgress < STALL_GRACE_MS) return
    const avgBps = config.__stallLastLoaded / (elapsed / 1000)
    if (avgBps >= STALL_THRESHOLD_BPS) return
    // 速率長時間 < 1KB/s，視為 stall。標記後 abort，由 response interceptor 接手 retry
    ctrl.__stallAbort = true
    try {
      ctrl.abort()
    } catch {
      /* ignore */
    }
  }, STALL_WATCHDOG_INTERVAL_MS)
}

function clearStallWatchdog(config) {
  if (config?.__stallTimer) {
    clearInterval(config.__stallTimer)
    config.__stallTimer = null
  }
}

// 並行請求同時打到 401 / token 過期時,只跑一次 logout flow
let _loggingOut = false
async function forceLogout() {
  if (_loggingOut) return
  _loggingOut = true
  try {
    // 動態 import 避免 axios 與 pinia store 的初始化順序耦合
    const { useAuthStore } = await import('@/stores/useAuthStore')
    useAuthStore().logout()
    // 已在 /login 就不重複導,避免登入頁打到 401 反覆切 hash
    if (!window.location.hash.includes('/login')) {
      window.location.hash = '#/login'
    }
  } finally {
    // 下個 tick 解鎖,讓同批請求都歸到本次,但之後再過期還能再觸發
    setTimeout(() => {
      _loggingOut = false
    }, 0)
  }
}

// 請求攔截器：加入 Authorization header；token 已過期則直接 logout,不送請求
request.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token')
    if (token) {
      if (isTokenExpired(token)) {
        forceLogout()
        return Promise.reject({
          response: { status: 401, data: { Message: '登入已過期，請重新登入' } },
        })
      }
      config.headers.Authorization = `Bearer ${token}`
    }
    // 只追蹤 GET，且 caller 沒自帶 signal 才掛全域 controller (尊重外部 abort 控制)
    if ((config.method || 'get').toLowerCase() === 'get' && !config.signal) {
      const controller = new AbortController()
      config.signal = controller.signal
      config.__abortController = controller
      inFlightGetControllers.add(controller)
      startStallWatchdog(config)
    }
    return config
  },
  (error) => Promise.reject(error),
)

// 回應攔截器：處理 401 / cleanup abort controller / 吞掉 cancel error / stall 自動重試
request.interceptors.response.use(
  (response) => {
    const ctrl = response.config?.__abortController
    if (ctrl) inFlightGetControllers.delete(ctrl)
    clearStallWatchdog(response.config)
    return response.data
  },
  (error) => {
    const ctrl = error.config?.__abortController
    if (ctrl) inFlightGetControllers.delete(ctrl)
    clearStallWatchdog(error.config)

    // stall 自動重試：只在 GET、由 stall watchdog 觸發、且非路由切換 abort、未超過重試上限時觸發
    const config = error.config
    const isStallAbort = ctrl?.__stallAbort && !ctrl?.__routeAbort
    const retryCount = config?.__stallRetryCount || 0
    if (isStallAbort && retryCount < MAX_STALL_RETRIES) {
      // 重置 signal/controller，讓 request interceptor 重新建立一個全新連線
      config.__stallRetryCount = retryCount + 1
      config.signal = undefined
      config.__abortController = undefined
      // 清掉 watchdog 相關欄位避免污染下一輪
      config.__stallTimer = null
      config.__stallStartAt = 0
      config.__stallLastProgressAt = 0
      config.__stallLastLoaded = 0
      config.onDownloadProgress = undefined
      return request(config)
    }

    // 切頁 abort 的 GET 仍走 reject:caller 用 axios.isCancel(err) 在 catch 開頭 return,
    // 即可保持「切頁不跳錯」的設計,同時讓 finally 能跑 (loading=false)。
    // 之前為避免跳錯而回傳永不 resolve 的 promise,會導致 loading 永遠卡住。
    if (error.response?.status === 401) {
      forceLogout()
    }
    return Promise.reject(error)
  },
)

export default request
