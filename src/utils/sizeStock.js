/**
 * 將商品的 size_stocks 陣列累加為 { size_option_id: qty } 與總計。
 * 後端傳回的 size_stocks 是 [{ size_option_id, qty, ... }]。
 */
export function buildStockMap(sizeStocks = []) {
  const map = {}
  let total = 0
  for (const ss of sizeStocks) {
    map[ss.size_option_id] = (map[ss.size_option_id] || 0) + ss.qty
    total += ss.qty
  }
  return { map, total }
}
