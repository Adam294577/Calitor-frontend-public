// 把目前已選的 vendor_id(可能多筆)強制併回 dropdown 的 options 列表。
//
// 動機:深度防禦。即使 useCodeQueryFilter 的 reset() 漏了某條未來新增的觸發路徑,
// 已選 id 永遠有對應 <el-option>,el-select 主框就不會 fallback 顯示 raw id —
// 至少使用者不會看到沒有中文的編號。
//
// 行為:
// - 若已選 id 已在 displayed → 不重覆
// - 若已選 id 不在 displayed 但在 allVendors → 附加到尾端
// - 若已選 id 不在 allVendors(被刪/失效)→ 不補,維持 displayed 原樣
// - selectedIds 內的 null / undefined / 重覆 id → 自動忽略 / 去重
export function computeDropdownVendors(displayed, allVendors, selectedIds) {
  const displayedIds = new Set(displayed.map((v) => v.id))
  const seenMiss = new Set()
  const miss = []
  for (const id of selectedIds) {
    if (id == null) continue
    if (displayedIds.has(id)) continue
    if (seenMiss.has(id)) continue
    const v = allVendors.find((x) => x.id === id)
    if (!v) continue
    miss.push(v)
    seenMiss.add(id)
  }
  return miss.length ? [...displayed, ...miss] : displayed
}
