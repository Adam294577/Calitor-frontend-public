// 入帳/結帳月份推算:由前端 env (VITE_CLOSE_MONTH_DAY) 決定結帳日,預設 26
// 出貨/進貨日 > 結帳日 → 入帳月份 = 下個月;否則 = 當月
// 例:結帳日=26,4/29 → 202605;4/26 → 202604

const RAW = import.meta.env.VITE_CLOSE_MONTH_DAY
const PARSED = parseInt(RAW, 10)
const CLOSING_DAY = Number.isFinite(PARSED) && PARSED > 0 && PARSED <= 31 ? PARSED : 26

export function getClosingDay() {
  return CLOSING_DAY
}

export function calcCloseMonth(dateStr) {
  if (!dateStr || dateStr.length < 8) return ''
  let y = parseInt(dateStr.substring(0, 4), 10)
  let m = parseInt(dateStr.substring(4, 6), 10)
  const d = parseInt(dateStr.substring(6, 8), 10)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return ''
  if (d > CLOSING_DAY) {
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return `${String(y).padStart(4, '0')}${String(m).padStart(2, '0')}`
}
