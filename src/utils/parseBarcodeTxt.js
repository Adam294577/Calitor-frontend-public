// 條碼匯入 TXT 解析(共用於條碼出貨 / 條碼進貨)
//
// 每行格式:`{客戶/庫點 code} {barcode} [qty]`(qty 預設 1)
// 同一客戶內重複條碼會合併 qty(空白差異視為同條碼,例如 "GB8219-21S04" / "GB8219-21 S04" 屬同一筆)

const FORMAT_FIELDS_INSUFFICIENT = '格式不符:欄位不足'
const BARCODE_EMPTY = '條碼欄為空'

// 後端 parser 對 model_code 做 TrimRight、用尾段比對尺碼 code,
// 故 "GB8219-21S04" 與 "GB8219-21 S04" 解析結果相同;前端 dedup key 也須忽略空白。
function normalizeBarcodeKey(barcode) {
  return barcode.replace(/\s+/g, '')
}

/**
 * 解析 TXT 文字內容
 * @param {string} text
 * @returns {{
 *   byCustCode: Map<string, Map<string, BarcodeEntry>>,
 *   formatErrors: ParseError[],
 *   totalCount: number,
 * }}
 *
 * BarcodeEntry: { line_no, raw_line, barcode, qty }
 * ParseError:   { line_no, raw_line, barcode, reason, level: 'error' | 'warning' }
 */
export function parseBarcodeTxt(text) {
  const rawLines = String(text || '').split(/\r?\n/)
  const byCustCode = new Map()
  const formatErrors = []
  let totalCount = 0

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1
    const trimmed = rawLines[i].trim()
    if (!trimmed) continue // 純空白行不算錯誤

    const parts = trimmed.split(/\s+/).filter((p) => p)
    if (parts.length < 2) {
      formatErrors.push({ line_no: lineNo, raw_line: trimmed, barcode: '', reason: FORMAT_FIELDS_INSUFFICIENT, level: 'error' })
      continue
    }

    const custCode = parts[0]
    let qty = 1
    let barcodeTokens = parts.slice(1)
    // 末尾若為純數字 → 視為 qty
    if (barcodeTokens.length >= 2) {
      const last = barcodeTokens[barcodeTokens.length - 1]
      if (/^\d+$/.test(last) && parseInt(last, 10) > 0) {
        qty = parseInt(last, 10)
        barcodeTokens = barcodeTokens.slice(0, -1)
      }
    }
    const barcode = barcodeTokens.join(' ')
    if (!barcode) {
      formatErrors.push({ line_no: lineNo, raw_line: trimmed, barcode: '', reason: BARCODE_EMPTY, level: 'error' })
      continue
    }

    if (!byCustCode.has(custCode)) byCustCode.set(custCode, new Map())
    const codeMap = byCustCode.get(custCode)
    const key = normalizeBarcodeKey(barcode)
    const existing = codeMap.get(key)
    if (existing) {
      existing.qty += qty
    } else {
      codeMap.set(key, { line_no: lineNo, raw_line: trimmed, barcode, qty })
    }
    totalCount++
  }

  return { byCustCode, formatErrors, totalCount }
}
