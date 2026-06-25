import request from './request'

// 商品銷售統計（多維度聚合報表）
//
// query: { group_by, category_level, category_id,
//          branch_code_from/to, brand_code_from/to, vendor_code_from/to,
//          model_code_from/to, date_from/to, created_on_from/to,
//          tx_type, trade_type }
// response.Data: { rows: [...], total: {...} }
export function getProductSalesStats(params = {}) {
  return request.get('/api/admin/reports/product-sales-stats', { params })
}
