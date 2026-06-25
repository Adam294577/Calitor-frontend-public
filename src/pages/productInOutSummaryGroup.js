// 將 detailRows 依 kind 分組,每組末尾插入合計列。
// 退貨列(is_return=true)的 qty 由後端 SQL 以 -ABS 回傳負值,
// 合計欄位用既有 += 加總時會自然抵掉,不需在前端再做 sign 計算。
export function groupDetailRowsByKind(detailRows) {
  const out = []
  const groups = new Map()
  for (const row of detailRows) {
    if (!groups.has(row.kind)) groups.set(row.kind, [])
    groups.get(row.kind).push(row)
  }
  for (const [kind, rows] of groups) {
    out.push(...rows.map((r) => ({ ...r, _type: 'data' })))
    const sizeTotals = {}
    let totalQty = 0
    for (const r of rows) {
      totalQty += r.total_qty || 0
      for (const [k, v] of Object.entries(r.sizes || {})) {
        sizeTotals[k] = (sizeTotals[k] || 0) + v
      }
    }
    out.push({
      _type: 'summary',
      kind,
      kind_label: rows[0]?.kind_label || kind,
      sizes: sizeTotals,
      total_qty: totalQty,
    })
  }
  return out
}
