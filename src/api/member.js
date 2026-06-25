import request from './request'

export function getMembers(params = {}) {
  return request.get('/api/admin/members', { params })
}
export function createMember(data) {
  return request.post('/api/admin/members', data)
}
export function updateMember(id, data) {
  return request.put(`/api/admin/members/${id}`, data)
}
export function deleteMember(id) {
  return request.delete(`/api/admin/members/${id}`)
}
export function getMemberTransactions(id, params = {}) {
  return request.get(`/api/admin/members/${id}/transactions`, { params })
}
