import request from './request'
import { arrayParamsSerializer } from './_utils'

export function getVendorStockSummary(params = {}) {
  return request.get('/api/admin/stocks/summary', {
    params,
    paramsSerializer: arrayParamsSerializer,
  })
}
