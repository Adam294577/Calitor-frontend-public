import request from './request'
import { arrayParamsSerializer } from './_utils'

export function getCustomerOrderSummary(params = {}) {
  return request.get('/api/admin/orders/summary', {
    params,
    paramsSerializer: arrayParamsSerializer,
  })
}
