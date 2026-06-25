import request from './request'

export function getInventory(params = {}) {
  return request.get('/api/admin/inventory', { params })
}
