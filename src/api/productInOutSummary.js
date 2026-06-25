import request from './request'

export function getProductInOutSummaryProducts(params = {}) {
  return request.get('/api/admin/reports/product-in-out-summary/products', { params })
}

export function getProductInOutSummaryDetail(params = {}) {
  return request.get('/api/admin/reports/product-in-out-summary/detail', { params })
}
