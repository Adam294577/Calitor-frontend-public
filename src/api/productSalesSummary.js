import request from './request'

export function getProductSalesSummary(params = {}) {
  return request.get('/api/admin/reports/product-sales-summary', { params })
}
