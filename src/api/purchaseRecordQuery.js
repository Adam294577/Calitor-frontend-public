import request from './request'

// 統計報表作業 — 進貨紀錄查詢
export function getPurchaseRecords(params = {}) {
  return request.get('/api/admin/reports/purchase-record-query', { params })
}
