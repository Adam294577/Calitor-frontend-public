import request from './request'

export function getRetailSells(params = {}) {
  return request.get('/api/admin/retail-sells', { params })
}
export function getRetailSell(id) {
  return request.get(`/api/admin/retail-sells/${id}`)
}
export function createRetailSell(data) {
  return request.post('/api/admin/retail-sells', data)
}
export function updateRetailSell(id, data) {
  return request.put(`/api/admin/retail-sells/${id}`, data)
}
export function deleteRetailSell(id) {
  return request.delete(`/api/admin/retail-sells/${id}`)
}
