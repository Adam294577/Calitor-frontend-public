import request from './request'

export function getVendors(params = {}) {
  return request.get('/api/admin/vendors', { params })
}
export function getVendorOptions() {
  return request.get('/api/admin/vendors/options')
}
export function createVendor(data) {
  return request.post('/api/admin/vendors', data)
}
export function updateVendor(id, data) {
  return request.put(`/api/admin/vendors/${id}`, data)
}
export function deleteVendor(id) {
  return request.delete(`/api/admin/vendors/${id}`)
}
