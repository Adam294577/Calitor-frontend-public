import request from './request'

export function getGathers(params = {}) {
  return request.get('/api/admin/gathers', { params })
}

export function getGather(id) {
  return request.get(`/api/admin/gathers/${id}`)
}

export function createGather(data) {
  return request.post('/api/admin/gathers', data)
}

export function updateGather(id, data) {
  return request.put(`/api/admin/gathers/${id}`, data)
}

export function deleteGather(id) {
  return request.delete(`/api/admin/gathers/${id}`)
}

export function getUnclearedShipments(customerId, params = {}) {
  return request.get(`/api/admin/gathers/uncleared/${customerId}`, { params })
}

export function getUnclearedShipmentsExclude(customerId, excludeGatherId, params = {}) {
  return request.get(`/api/admin/gathers/uncleared/${customerId}`, { params: { ...params, exclude_gather_id: excludeGatherId } })
}

export function getPrepaidCredit(customerId) {
  return request.get(`/api/admin/gathers/prepaid-credit/${customerId}`)
}
