import request from './request'

export function getModifies(params = {}) {
  return request.get('/api/admin/modifies', { params })
}
export function getModify(id) {
  return request.get(`/api/admin/modifies/${id}`)
}
export function createModify(data) {
  return request.post('/api/admin/modifies', data)
}
export function updateModify(id, data) {
  return request.put(`/api/admin/modifies/${id}`, data)
}
export function deleteModify(id) {
  return request.delete(`/api/admin/modifies/${id}`)
}
