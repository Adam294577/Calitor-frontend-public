import request from './request'

// ==================== FirewallIP (防火牆 IP) ====================
export function getFirewallIPs(params = {}) {
  return request.get('/api/admin/firewall-ips', { params })
}
export function createFirewallIP(data) {
  return request.post('/api/admin/firewall-ips', data)
}
export function updateFirewallIP(id, data) {
  return request.put(`/api/admin/firewall-ips/${id}`, data)
}
export function deleteFirewallIP(id) {
  return request.delete(`/api/admin/firewall-ips/${id}`)
}
