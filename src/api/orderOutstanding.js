import request from './request'

export function getOrderOutstanding(params = {}) {
  return request.get('/api/admin/orders/outstanding', {
    params,
    paramsSerializer: (p) => {
      const parts = []
      for (const [key, val] of Object.entries(p)) {
        if (Array.isArray(val)) {
          val.forEach((v) => parts.push(`${key}=${encodeURIComponent(v)}`))
        } else {
          parts.push(`${key}=${encodeURIComponent(val)}`)
        }
      }
      return parts.join('&')
    },
  })
}

export function stopOrder(id) {
  return request.put(`/api/admin/orders/${id}/stop`)
}

// 逐列停貨：只停該訂單下指定 product_id 的明細列
export function stopOrderItems(id, productIds) {
  return request.put(`/api/admin/orders/${id}/stop-items`, { product_ids: productIds })
}
