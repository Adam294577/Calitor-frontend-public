import ExcelJS from 'exceljs'

/**
 * 將 2D 陣列輸出為 xlsx。
 *
 * @param {(string|number)[][]} aoa - 第一列為表頭，其後為資料。
 * @param {string} fileName - 下載檔名，不含副檔名。
 * @param {object} [options]
 * @param {string} [options.sheetName='Sheet1']
 * @param {Array<{s: {r: number, c: number}, e: {r: number, c: number}}>} [options.merges]
 *   合併儲存格範圍（例如群組表頭，0-indexed）。
 * @param {number[]} [options.colWidths] - 各欄字元寬（近似 Excel 寬度單位）。
 * @param {{rows?: number, cols?: number}} [options.freeze] - 凍結窗格：rows 為要凍結的列數（從第 1 列起算），cols 為要凍結的欄數（從 A 欄起算）。
 * @param {Object<number, {font?: object, alignment?: object, height?: number, fill?: object}>} [options.rowStyles]
 *   依 0-indexed 列號套用列級樣式（exceljs Row 屬性，例如 font、alignment、height、fill）。
 * @returns {Promise<void>} 完成下載觸發後 resolve；ExcelJS 內部失敗會 reject，呼叫端應 await 並 try/catch。
 */
export async function exportAoaToExcel(aoa, fileName, options = {}) {
  const { sheetName = 'Sheet1', merges, colWidths, freeze, rowStyles } = options

  const wb = new ExcelJS.Workbook()
  const wsOptions = {}
  if (freeze && (freeze.rows > 0 || freeze.cols > 0)) {
    wsOptions.views = [{ state: 'frozen', xSplit: freeze.cols || 0, ySplit: freeze.rows || 0 }]
  }
  const ws = wb.addWorksheet(sheetName, wsOptions)

  for (const row of aoa) ws.addRow(row)

  // 消除 Excel「Number stored as text」綠色三角警示:
  // 1. 一般純整數("35"、"1820"、"20260101"):直接轉成 Number。
  // 2. 前導零純整數("001"、"002"):轉成 Number + 套用 numFmt='000…' 保留顯示寬度
  //    (Excel 仍視為數字、不再 flag,顯示仍是 "001")。
  // 3. 小數字串("0.26"、"100.00"、"32.14"):轉成 Number + 套用 numFmt='0.00…'
  //    依小數位數保留顯示精度(如 100 → "100.00")。
  // 保留為字串的情況:"34-"(尾隨負號)、超過 safe int、含非數字字元等。
  // 已經是 Number 的 cell 不動。
  const pureIntRe = /^-?\d+$/
  const leadingZeroRe = /^0\d+$/
  const decimalRe = /^-?\d+\.\d+$/
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (typeof cell.value !== 'string') return
      const v = cell.value
      if (pureIntRe.test(v)) {
        const n = Number(v)
        if (!Number.isSafeInteger(n)) return
        if (String(n) === v) {
          cell.value = n
        } else if (leadingZeroRe.test(v)) {
          cell.value = n
          cell.numFmt = '0'.repeat(v.length)
        }
      } else if (decimalRe.test(v)) {
        const n = Number(v)
        if (!Number.isFinite(n)) return
        const decCount = v.split('.')[1].length
        cell.value = n
        cell.numFmt = `0.${'0'.repeat(decCount)}`
      }
    })
  })

  // 列級樣式：套到 row 物件、再每個 cell 重套一次（避開 exceljs row-level style 偶爾失靈）
  if (rowStyles) {
    for (const [rowIdxStr, style] of Object.entries(rowStyles)) {
      const row = ws.getRow(Number(rowIdxStr) + 1) // exceljs 1-indexed
      if (style.font) row.font = style.font
      if (style.alignment) row.alignment = style.alignment
      if (style.height) row.height = style.height
      if (style.fill) row.fill = style.fill
      row.eachCell({ includeEmpty: true }, (cell) => {
        if (style.font) cell.font = { ...(cell.font || {}), ...style.font }
        if (style.alignment) cell.alignment = { ...(cell.alignment || {}), ...style.alignment }
        if (style.fill) cell.fill = style.fill
      })
    }
  }

  if (merges) {
    for (const m of merges) {
      // exceljs mergeCells 1-indexed
      ws.mergeCells(m.s.r + 1, m.s.c + 1, m.e.r + 1, m.e.c + 1)
    }
  }

  if (colWidths && colWidths.length) {
    colWidths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w
    })
  }

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${fileName}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
