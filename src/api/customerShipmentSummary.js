import request from './request'
import { arrayParamsSerializer } from './_utils'

export function getCustomerShipmentSummary(params = {}) {
  return request.get('/api/admin/shipments/summary', {
    params,
    paramsSerializer: arrayParamsSerializer,
  })
}
