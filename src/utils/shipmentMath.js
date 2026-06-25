// 出貨/條碼匯入金額計算純函式
// 集中規範金額一律整數(`Math.round`),供 shipments / SizeQtyTable 重用

// === 單列(row)層 ===

// 單列金額(未稅,ship_price * qty)
export function rowAmountNoTax(row) {
  return (row?.qty || 0) * (row?.ship_price || 0)
}

// 單列金額(含稅)
// taxMode 1(含稅模式):ship_price 已是含稅 → 直接 qty*price
// taxMode 2(應稅模式):× (1 + rate/100)
export function rowAmountTaxIncl(row, taxMode, taxRate) {
  const qty = row?.qty || 0
  const price = row?.ship_price || 0
  if (taxMode === 1) return Math.round(price * qty)
  return Math.round(price * qty * (1 + (taxRate || 0) / 100))
}

// 顯示用的另一面單價:應稅模式顯示括號內為含稅單價 = price * (1+rate/100)
// 含稅模式 / 無稅率時,括號等於主數字
export function priceWithTax(price, taxMode, taxRate) {
  const r = taxRate || 0
  if (!r || taxMode === 1) return price || 0
  return Math.round((price || 0) * (1 + r / 100))
}

// === group(分組,單一客戶)層 ===

// 分組合計數量
export function groupTotalQty(g) {
  if (!g?.items?.length) return 0
  return g.items.reduce((s, i) => s + (i.qty || 0), 0)
}

// 分組累計未稅金額(以各列 ship_price 為基準)
export function groupTotalAmount(g) {
  if (!g?.items?.length) return 0
  return g.items.reduce((s, i) => s + (i.qty || 0) * (i.ship_price || 0), 0)
}

// 分組稅金(taxMode 1 不另列稅,回 0)
export function groupTaxAmount(g) {
  if (!g) return 0
  if (g.tax_mode === 1) return 0
  return Math.round((groupTotalAmount(g) * (g.tax_rate || 0)) / 100)
}

// 分組小計(累計+稅金,折扣前)
export function groupSubtotalWithTax(g) {
  return groupTotalAmount(g) + groupTaxAmount(g)
}

// 依 discount_percent 自動算折扣金額(用於初始化 / narrow watch 重算)
export function groupAutoDiscountAmount(g) {
  if (!g) return 0
  const pct = g.discount_percent
  if (pct == null) return 0
  return Math.round((groupSubtotalWithTax(g) * (100 - pct)) / 100)
}

// 分組成交金額 = 小計 - 已存的 discount_amount(允許 manual override)
export function groupTotalWithTax(g) {
  return groupSubtotalWithTax(g) - (g?.discount_amount || 0)
}
