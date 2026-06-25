import request from './request'

export function getPurchases(params = {}) {
  return request.get('/api/admin/purchases', { params })
}
export function getPurchase(id) {
  return request.get(`/api/admin/purchases/${id}`)
}
export function createPurchase(data) {
  return request.post('/api/admin/purchases', data)
}
export function updatePurchase(id, data) {
  return request.put(`/api/admin/purchases/${id}`, data)
}
export function deletePurchase(id) {
  return request.delete(`/api/admin/purchases/${id}`)
}
export function stopPurchase(id) {
  return request.put(`/api/admin/purchases/${id}/stop`)
}

// 逐列停交：只停該採購單下指定 product_id 的明細列
export function stopPurchaseItems(id, productIds) {
  return request.put(`/api/admin/purchases/${id}/stop-items`, { product_ids: productIds })
}
export function getVendorPurchaseOutstandingMap(vendorId, excludePurchaseId) {
  const params = excludePurchaseId ? { exclude_purchase_id: excludePurchaseId } : {}
  return request.get(`/api/admin/vendors/${vendorId}/purchase-outstanding-map`, { params })
}
export function searchProducts(params = {}) {
  return request.get('/api/admin/products/search', { params })
}
export function searchPurchaseItems(params = {}) {
  return request.get('/api/admin/purchases/search-items', { params })
}
