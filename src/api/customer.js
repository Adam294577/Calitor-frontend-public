import request from './request'

export function getCustomers(params = {}) {
  return request.get('/api/admin/customers', { params })
}
export function getCustomerOptions() {
  return request.get('/api/admin/customers/options')
}
export function createCustomer(data) {
  return request.post('/api/admin/customers', data)
}
export function updateCustomer(id, data) {
  return request.put(`/api/admin/customers/${id}`, data)
}
export function deleteCustomer(id) {
  return request.delete(`/api/admin/customers/${id}`)
}
