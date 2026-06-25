import request from './request'
import { arrayParamsSerializer } from './_utils'

export { stopPurchase, stopPurchaseItems } from './purchase'

export function getPurchaseOutstanding(params = {}) {
  return request.get('/api/admin/purchases/outstanding', {
    params,
    paramsSerializer: arrayParamsSerializer,
  })
}
