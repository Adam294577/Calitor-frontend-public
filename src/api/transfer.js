import request from './request'

export function getTransfers(params = {}) {
  return request.get('/api/admin/transfers', { params })
}

export function getTransfer(id) {
  return request.get(`/api/admin/transfers/${id}`)
}

export function createTransfer(data) {
  return request.post('/api/admin/transfers', data)
}

export function updateTransfer(id, data) {
  return request.put(`/api/admin/transfers/${id}`, data)
}

export function deleteTransfer(id) {
  return request.delete(`/api/admin/transfers/${id}`)
}

export function confirmTransfer(id) {
  return request.put(`/api/admin/transfers/${id}/confirm`)
}

export function transferBarcodeParse(data) {
  return request.post('/api/admin/transfers/barcode-parse', data)
}

export function createTransferBatch(data) {
  return request.post('/api/admin/transfers/batch', data)
}
