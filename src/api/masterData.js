import request from './request'

// ==================== ProductBrand (品牌) ====================
export function getProductBrands(params = {}) {
  return request.get('/api/admin/product-brands', { params })
}
export function createProductBrand(data) {
  return request.post('/api/admin/product-brands', data)
}
export function updateProductBrand(id, data) {
  return request.put(`/api/admin/product-brands/${id}`, data)
}
export function deleteProductBrand(id) {
  return request.delete(`/api/admin/product-brands/${id}`)
}

// ==================== Brand (對帳品牌) ====================
export function getBrands(params = {}) {
  return request.get('/api/admin/brands', { params })
}
export function createBrand(data) {
  return request.post('/api/admin/brands', data)
}
export function updateBrand(id, data) {
  return request.put(`/api/admin/brands/${id}`, data)
}
export function deleteBrand(id) {
  return request.delete(`/api/admin/brands/${id}`)
}

// ==================== Bank (銀行帳號) ====================
export function getBanks(params = {}) {
  return request.get('/api/admin/banks', { params })
}
export function createBank(data) {
  return request.post('/api/admin/banks', data)
}
export function updateBank(id, data) {
  return request.put(`/api/admin/banks/${id}`, data)
}
export function deleteBank(id) {
  return request.delete(`/api/admin/banks/${id}`)
}

// ==================== Location ====================
export function getLocations(params = {}) {
  return request.get('/api/admin/locations', { params })
}
export function createLocation(data) {
  return request.post('/api/admin/locations', data)
}
export function updateLocation(id, data) {
  return request.put(`/api/admin/locations/${id}`, data)
}
export function deleteLocation(id) {
  return request.delete(`/api/admin/locations/${id}`)
}

// ==================== TWPostalArea ====================
export function getPostalAreas(params = {}) {
  return request.get('/api/admin/postal-areas', { params })
}
export function createPostalArea(data) {
  return request.post('/api/admin/postal-areas', data)
}
export function updatePostalArea(id, data) {
  return request.put(`/api/admin/postal-areas/${id}`, data)
}
export function deletePostalArea(id) {
  return request.delete(`/api/admin/postal-areas/${id}`)
}

// ==================== MemberTier ====================
export function getMemberTiers(params = {}) {
  return request.get('/api/admin/member-tiers', { params })
}
export function createMemberTier(data) {
  return request.post('/api/admin/member-tiers', data)
}
export function updateMemberTier(id, data) {
  return request.put(`/api/admin/member-tiers/${id}`, data)
}
export function deleteMemberTier(id) {
  return request.delete(`/api/admin/member-tiers/${id}`)
}

// ==================== VendorCategory ====================
export function getVendorCategories(params = {}) {
  return request.get('/api/admin/vendor-categories', { params })
}
export function createVendorCategory(data) {
  return request.post('/api/admin/vendor-categories', data)
}
export function updateVendorCategory(id, data) {
  return request.put(`/api/admin/vendor-categories/${id}`, data)
}
export function deleteVendorCategory(id) {
  return request.delete(`/api/admin/vendor-categories/${id}`)
}

// ==================== Currency ====================
export function getCurrencies(params = {}) {
  return request.get('/api/admin/currencies', { params })
}
export function createCurrency(data) {
  return request.post('/api/admin/currencies', data)
}
export function updateCurrency(id, data) {
  return request.put(`/api/admin/currencies/${id}`, data)
}
export function deleteCurrency(id) {
  return request.delete(`/api/admin/currencies/${id}`)
}

// ==================== ProductCategory (by level 1~5) ====================
export function getProductCategories(level, params = {}) {
  return request.get(`/api/admin/product-categories/${level}`, { params })
}
export function createProductCategory(level, data) {
  return request.post(`/api/admin/product-categories/${level}`, data)
}
export function updateProductCategory(level, id, data) {
  return request.put(`/api/admin/product-categories/${level}/${id}`, data)
}
export function deleteProductCategory(level, id) {
  return request.delete(`/api/admin/product-categories/${level}/${id}`)
}

// ==================== SizeGroup ====================
export function getSizeGroups(params = {}) {
  return request.get('/api/admin/size-groups', { params })
}
export function createSizeGroup(data) {
  return request.post('/api/admin/size-groups', data)
}
export function updateSizeGroup(id, data) {
  return request.put(`/api/admin/size-groups/${id}`, data)
}
export function deleteSizeGroup(id) {
  return request.delete(`/api/admin/size-groups/${id}`)
}

// ==================== SizeOption ====================
export function getSizeOptions(params = {}) {
  return request.get('/api/admin/size-options', { params })
}
export function createSizeOption(data) {
  return request.post('/api/admin/size-options', data)
}
export function updateSizeOption(id, data) {
  return request.put(`/api/admin/size-options/${id}`, data)
}
export function deleteSizeOption(id) {
  return request.delete(`/api/admin/size-options/${id}`)
}

// ==================== MaterialOption ====================
export function getMaterialOptions(params = {}) {
  return request.get('/api/admin/material-options', { params })
}
export function createMaterialOption(data) {
  return request.post('/api/admin/material-options', data)
}
export function updateMaterialOption(id, data) {
  return request.put(`/api/admin/material-options/${id}`, data)
}
export function deleteMaterialOption(id) {
  return request.delete(`/api/admin/material-options/${id}`)
}
