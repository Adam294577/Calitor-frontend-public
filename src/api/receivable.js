import request from './request'

export function getReceivables(params = {}) {
  return request.get('/api/admin/receivables', { params })
}

export function getReceivableCustomers(params = {}) {
  return request.get('/api/admin/receivables/customers', { params })
}

export function getReceivableAging(params = {}) {
  return request.get('/api/admin/receivables/aging', { params })
}
