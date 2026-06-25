import { getMenuTree } from '@/api/admin'
import { getAccount } from '@/utils/jwt'
import { useAuthStore } from './useAuthStore'

const CACHE_VERSION = 'v1'
const CACHE_PREFIX = 'calitor_menu_tree:'

function getCacheKey() {
  const account = getAccount(localStorage.getItem('token'))
  if (!account) return null
  return `${CACHE_PREFIX}${CACHE_VERSION}:${account}`
}

function readCache() {
  const key = getCacheKey()
  if (!key) return null
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

function writeCache(tree) {
  const key = getCacheKey()
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify(tree))
  } catch {}
}

function purgeOtherUsersCache() {
  const currentKey = getCacheKey()
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i)
    if (k?.startsWith(CACHE_PREFIX) && k !== currentKey) {
      localStorage.removeItem(k)
    }
  }
}

export const usePermissionStore = defineStore('permission', () => {
  const authStore = useAuthStore()

  const menuTree = ref(readCache() || [])

  function hasPermission(key) {
    if (!authStore.user) return false
    if (authStore.user.is_super) return true
    return authStore.permissions.includes(key)
  }

  let _menuPromise = null
  async function refreshMenu(force = false) {
    if (!force && _menuPromise) return _menuPromise
    _menuPromise = (async () => {
      try {
        const res = await getMenuTree()
        menuTree.value = res.Data || []
        writeCache(menuTree.value)
        purgeOtherUsersCache()
      } finally {
        _menuPromise = null
      }
    })()
    return _menuPromise
  }

  function clear() {
    menuTree.value = []
    const key = getCacheKey()
    if (key) localStorage.removeItem(key)
  }

  return { hasPermission, menuTree, refreshMenu, clear }
})
