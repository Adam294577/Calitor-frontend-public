import request from './request'
import { arrayParamsSerializer } from './_utils'

export function getVendorPurchaseSummary(params = {}) {
  return request.get('/api/admin/purchases/summary', {
    params,
    paramsSerializer: arrayParamsSerializer,
  })
}
