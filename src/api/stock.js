import request from './request'

export function getStocks(params = {}) {
  return request.get('/api/admin/stocks', { params })
}
export function getStock(id) {
  return request.get(`/api/admin/stocks/${id}`)
}
export function createStock(data) {
  return request.post('/api/admin/stocks', data)
}
export function updateStock(id, data) {
  return request.put(`/api/admin/stocks/${id}`, data)
}
export function deleteStock(id) {
  return request.delete(`/api/admin/stocks/${id}`)
}
export function searchPurchases(params = {}) {
  return request.get('/api/admin/purchases/search', { params })
}

// 條碼輸入進貨
export function stockBarcodeParse(data) {
  return request.post('/api/admin/stocks/barcode-parse', data)
}
export function createStockBatch(data) {
  return request.post('/api/admin/stocks/batch', data)
}
export function getVendorRecentPurchasePrice(vendorId, params = {}) {
  return request.get(`/api/admin/vendors/${vendorId}/recent-purchase-price`, { params })
}
