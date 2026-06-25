import request from './request'

export function getOrders(params = {}) {
  return request.get('/api/admin/orders', { params })
}
export function getOrder(id) {
  return request.get(`/api/admin/orders/${id}`)
}
export function createOrder(data) {
  return request.post('/api/admin/orders', data)
}
export function updateOrder(id, data) {
  return request.put(`/api/admin/orders/${id}`, data)
}
export function deleteOrder(id) {
  return request.delete(`/api/admin/orders/${id}`)
}
export function stopOrder(id) {
  return request.put(`/api/admin/orders/${id}/stop`)
}
export function getCustomerOrderOutstandingMap(customerId, excludeOrderId) {
  const params = excludeOrderId ? { exclude_order_id: excludeOrderId } : {}
  return request.get(`/api/admin/customers/${customerId}/order-outstanding-map`, { params })
}
