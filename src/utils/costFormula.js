// 套用「採購→進貨」成本轉換:成本 = 原幣價 × currency.exchange_rate + currency.extra
// currency 物件來自 currencies API(欄位 exchange_rate / extra),找不到時 fallback 為原價。
function toFiniteNumber(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function applyCurrencyCost(currency, price) {
  const p = toFiniteNumber(price)
  if (!currency) return Math.round(p)
  const rate = toFiniteNumber(currency.exchange_rate) || 1
  const extra = toFiniteNumber(currency.extra) || 0
  return Math.round(p * rate + extra)
}
