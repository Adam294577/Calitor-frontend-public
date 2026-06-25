/**
 * 解析 JWT token payload（不驗證簽名，僅前端解碼用）
 */
export function parseJwt(token) {
  if (!token) return null
  try {
    const base64Url = token.split('.')[1]
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(
      decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join(''),
      ),
    )
    return payload
  } catch {
    return null
  }
}

/** 從 token 取得權限列表 */
export function getPermissions(token) {
  return parseJwt(token)?.Permissions || []
}

/** 從 token 取得帳號名稱 */
export function getAccount(token) {
  return parseJwt(token)?.Account || ''
}

/** 檢查 token 是否已過期 */
export function isTokenExpired(token) {
  const payload = parseJwt(token)
  if (!payload?.exp) return true
  return Date.now() >= payload.exp * 1000
}
