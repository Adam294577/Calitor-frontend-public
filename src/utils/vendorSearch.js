// 主檔下拉(廠商/客戶)模糊搜尋共用邏輯:
// 1. code / name / short_name 任一含 query 即匹配
// 2. code 前綴匹配優先 (例:輸入 54 時,540/541 排在 054/154 前)
// 3. 同優先層級內維持輸入陣列順序 (上游通常已 code ASC)
//
// emptyLimit:只在「query 為空」時生效,限制初始/清空時 render 的筆數,
//   避免大型主檔(數百~數千筆)一次 render 全部造成卡頓。
//   有輸入字串時不截斷,讓使用者一定搜尋得到目標。
//
// ⚠️ Vue page/component 用的下拉,請改用 @/composables/useCodeQueryFilter,
//    它已內建 query ref + debounce + dropdown close 自動重置(避免搜尋字殘留
//    污染 displayed 陣列、造成 v-model 已選 id 對不到 option、label 顯示空白)。
//    本函式只剩 composable 內部 / 非 Vue 環境使用。
export function filterByCodeQuery(items, query, emptyLimit = 0) {
  const q = (query || '').trim().toLowerCase()
  if (!q) return emptyLimit > 0 ? items.slice(0, emptyLimit) : items
  const matches = items.filter(
    (v) =>
      (v.code && v.code.toLowerCase().includes(q)) ||
      (v.name && v.name.toLowerCase().includes(q)) ||
      (v.short_name && v.short_name.toLowerCase().includes(q)),
  )
  matches.sort((a, b) => ((a.code || '').toLowerCase().startsWith(q) ? 0 : 1) - ((b.code || '').toLowerCase().startsWith(q) ? 0 : 1))
  return matches
}

// 向後相容別名,新程式請用 filterByCodeQuery
export const filterVendorsByQuery = filterByCodeQuery
