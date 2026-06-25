import { getPermissions } from '@/utils/jwt'

export const useAuthStore = defineStore('auth', () => {
  const token = ref(localStorage.getItem('token') || '')
  const user = ref(null)
  const permissions = computed(() => getPermissions(token.value))

  const isLoggedIn = computed(() => !!token.value)

  function setAuth(data) {
    token.value = data.token
    user.value = data.admin
    localStorage.setItem('token', data.token)
  }

  function setUserInfo(data) {
    if (data.token) {
      token.value = data.token
      localStorage.setItem('token', data.token)
    }
    user.value = data.admin
  }

  function logout() {
    token.value = ''
    user.value = null
    localStorage.removeItem('token')

    // 動態 import 避免 store 之間循環初始化
    import('./usePermissionStore').then(({ usePermissionStore }) => {
      usePermissionStore().clear()
    })
    // 清掉 master data,避免 A 帳號殘留到 B 帳號
    import('./useOptionsStore').then(({ useOptionsStore }) => {
      useOptionsStore().clearAll()
    })
  }

  return { token, user, permissions, isLoggedIn, setAuth, setUserInfo, logout }
})
