import request from './request'

export function login(account, password) {
  return request.post('/api/admin/login', { account, password })
}

export function getMe() {
  return request.get('/api/admin/me')
}

export function changePassword(old_password, new_password) {
  return request.put('/api/admin/password', { old_password, new_password })
}

export function getAccounts() {
  return request.get('/api/admin/accounts')
}

export function createAccount(data) {
  return request.post('/api/admin/accounts', data)
}

export function updateAccount(id, data) {
  return request.put(`/api/admin/accounts/${id}`, data)
}

export function disableAccount(id, is_disabled) {
  return request.put(`/api/admin/accounts/${id}/disable`, { is_disabled })
}

export function resetAccountPassword(id, new_password) {
  return request.patch(`/api/admin/accounts/${id}/password`, { new_password })
}

export function getRoles() {
  return request.get('/api/admin/roles')
}

export function getPermissions() {
  return request.get('/api/admin/permissions')
}

export function createRole(data) {
  return request.post('/api/admin/roles', data)
}

export function updateRole(id, data) {
  return request.put(`/api/admin/roles/${id}`, data)
}

export function deleteRole(id) {
  return request.delete(`/api/admin/roles/${id}`)
}

export function getMenuTree() {
  return request.get('/api/admin/menu')
}

export function getPermissionTree() {
  return request.get('/api/admin/permission-tree')
}

export function getRolePermissions(roleId) {
  return request.get(`/api/admin/roles/${roleId}/permissions`)
}

export function updateRolePermissions(roleId, permissionIds) {
  return request.put(`/api/admin/roles/${roleId}/permissions`, { permission_ids: permissionIds })
}

export function getMenuSettings() {
  return request.get('/api/admin/menu-settings')
}

export function updateMenuSettings(items) {
  return request.put('/api/admin/menu-settings', { items })
}
