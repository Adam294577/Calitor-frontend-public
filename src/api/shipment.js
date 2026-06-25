import request from './request'

export function getShipments(params = {}) {
  return request.get('/api/admin/shipments', { params })
}
export function getShipment(id) {
  return request.get(`/api/admin/shipments/${id}`)
}
export function createShipment(data) {
  return request.post('/api/admin/shipments', data)
}
export function updateShipment(id, data) {
  return request.put(`/api/admin/shipments/${id}`, data)
}
export function deleteShipment(id) {
  return request.delete(`/api/admin/shipments/${id}`)
}
export function searchOrders(params = {}) {
  return request.get('/api/admin/orders/search', { params })
}
export function searchOrderItems(params = {}) {
  return request.get('/api/admin/orders/search-items', { params })
}
export function getCustomerCredit(customerId) {
  return request.get(`/api/admin/shipments/credit/${customerId}`)
}
export function barcodeParse(data) {
  return request.post('/api/admin/shipments/barcode-parse', data)
}
export function createShipmentBatch(data) {
  return request.post('/api/admin/shipments/batch', data)
}
export function getShipmentHistoryQtyBatch(data) {
  return request.post('/api/admin/shipments/history-qty-batch', data)
}
