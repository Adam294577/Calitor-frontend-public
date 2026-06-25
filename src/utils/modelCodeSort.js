// model_code 自然排序 — 規則對齊後端 controllers/sort_model_code.go::ModelCodeNaturalLess。
// 後端儲存時會依此規則覆寫 item_order;前端在送出前先以同樣規則排 form.items,
// 「儲存後不關閉」時畫面才會立刻顯示與 DB 一致的順序,而非前端輸入先後。
//
// 排序鍵(依序):
//   1. 開頭非數字 (例 "GB"、"N")
//   2. 第一段數字當 int (例 8210、1843)
//   3. 中段非「-」(例 ""、"W")
//   4. 「-」後尾段數字當 int (例 1、96)
//   fallback: 完整字串
//
// 範例:GB8019-15 < GB8030-01 < GB8019-9 排在 -01 之後但 -15 之前 (純數值比)

const reLeading = /^([^0-9]*)/
const reFirstNum = /^[^0-9]*([0-9]+)/
const reMiddle = /^[^0-9]*[0-9]+([^-]*)/
const reTailNum = /-([0-9]+)$/

function naturalKey(s) {
  const m1 = reLeading.exec(s)
  const k1 = m1 ? m1[1] : ''
  const m2 = reFirstNum.exec(s)
  const k2 = m2 ? parseInt(m2[1], 10) : 0
  const m3 = reMiddle.exec(s)
  const k3 = m3 ? m3[1] : ''
  const m4 = reTailNum.exec(s)
  const k4 = m4 ? parseInt(m4[1], 10) : 0
  return [k1, k2, k3, k4]
}

// 兩個 model_code 的自然序比較;a < b 回傳 true。
export function modelCodeNaturalLess(a, b) {
  const [a1, a2, a3, a4] = naturalKey(a)
  const [b1, b2, b3, b4] = naturalKey(b)
  if (a1 !== b1) return a1 < b1
  if (a2 !== b2) return a2 < b2
  if (a3 !== b3) return a3 < b3
  if (a4 !== b4) return a4 < b4
  return a < b
}

// 對 items 陣列做穩定排序(原陣列不動,回傳新陣列)。
// 規則:
//   - 空 model_code (未選商品 / getModelCode 回空) 排到最後
//   - 同 model_code 之間以原 index 升冪做 stable fallback (符合 SizeQtyTable
//     「同型號可重複選」的綁定情境,例如一列綁訂貨單、另一列自由出貨,順序不打散)
//
// getModelCode: (item) => string | undefined,預設取 item._product?.model_code
export function sortItemsByModelCode(items, getModelCode = (it) => it?._product?.model_code) {
  if (!Array.isArray(items) || items.length === 0) return items
  const indexed = items.map((it, i) => ({ it, i, code: getModelCode(it) || '' }))
  indexed.sort((a, b) => {
    if (a.code === '' && b.code === '') return a.i - b.i
    if (a.code === '') return 1
    if (b.code === '') return -1
    if (a.code === b.code) return a.i - b.i
    return modelCodeNaturalLess(a.code, b.code) ? -1 : 1
  })
  return indexed.map((x) => x.it)
}
