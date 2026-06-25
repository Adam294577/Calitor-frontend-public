import request from './request'

export function uploadProductImage(file) {
  const formData = new FormData()
  formData.append('file', file)
  return request.post('/api/admin/upload/product-image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

export function deleteProductImage(objectName) {
  return request.delete('/api/admin/upload/product-image', {
    data: { object_name: objectName },
  })
}
