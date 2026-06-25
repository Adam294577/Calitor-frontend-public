import dayjs from 'dayjs'

const GROUP_CODE_COL_WIDTH = 5
const SIZE_COL_WIDTH = 5

const blankIfZero = (v) => (v === 0 || v === '0' ? '' : v)

/**
 * 建構庫存明細查詢(C411 總計格式)的 Excel aoa 與排版選項。
 * @param {object} args
 * @param {Array} args.allRows - 全資料的 inventoryRow 陣列
 * @param {{ total_qty?: number, sizes?: Object<string, number> }} args.summary - 全資料合計
 * @param {{ id?: number, name?: string, short_name?: string } | null} args.customer - 篩選的客戶物件
 * @param {{ nameSpec?: boolean, createdOn?: boolean, cost?: boolean, wholesale?: boolean }} [args.show] - 可選欄位的顯示開關,預設全開
 * @param {string[]} [args.filterLines] - 搜尋條件摘要(每條一列、靠左、merge 整列寬)。
 */
export function buildInventoryC411Aoa({ allRows, summary, customer, show = {}, filterLines = [] }) {
  const showNameSpec = show.nameSpec !== false
  const showCreatedOn = show.createdOn !== false
  const showCost = show.cost !== false
  const showWholesale = show.wholesale !== false

  const today = dayjs().format('YYYYMMDD')
  const companyName = customer ? customer.name : '佳立特有限公司'
  const dateRow = `製表日期:${today}`

  // 動態組欄。商品型號 / 合計 必顯;其他依 show 旗標。
  const cols = [{ label: '商品型號', width: 15, get: (r) => r.model_code, footer: '合計' }]
  if (showNameSpec) cols.push({ label: '品名規格', width: 18, get: (r) => r.name_spec || '', footer: '' })
  if (showCreatedOn) cols.push({ label: '建檔日', width: 10, get: (r) => r.created_on, footer: '' })
  if (showCost) cols.push({ label: '成本', width: 8, get: (r) => r.cost_start, footer: '' })
  cols.push({ label: '合計', width: 8, get: (r) => r.total_qty, footer: summary?.total_qty || 0 })
  if (showWholesale) cols.push({ label: '批價', width: 10, get: (r) => Math.round(r.wholesale_tax_incl || 0), footer: '' })

  const labelColCount = cols.length

  // 收集段碼 + size_options(同段碼各列 size_options 相同,取首見)
  const groupMap = new Map()
  for (const r of allRows) {
    if (!groupMap.has(r.size_group_code) && r.size_options?.length) {
      groupMap.set(r.size_group_code, r.size_options)
    }
  }
  const groupCodes = [...groupMap.keys()]
  const N = groupCodes.length

  // 寬度:取最長段碼 vs summary 最大 sort_order
  let maxSize = 0
  for (const opts of groupMap.values()) maxSize = Math.max(maxSize, opts.length)
  for (const k of Object.keys(summary?.sizes || {})) maxSize = Math.max(maxSize, parseInt(k, 10))

  const pad = (arr) => {
    while (arr.length < maxSize) arr.push('')
    return arr
  }

  const labelRow = cols.map((c) => c.label)
  const blankLabelRow = labelRow.map(() => '')

  const groupHeaderRows = groupCodes.map((code, i) => {
    const opts = groupMap.get(code)
    const sizeCells = pad(opts.map((o) => o.label || o.code || ''))
    return i === 0 ? [...labelRow, code, ...sizeCells] : [...blankLabelRow, code, ...sizeCells]
  })

  const dataRows = allRows.map((r) => {
    const qtys = pad((r.size_options || []).map((o) => blankIfZero(r.sizes[String(o.id)] || 0)))
    return [...cols.map((c) => c.get(r)), r.size_group_code, ...qtys]
  })

  const footerSizes = []
  for (let i = 1; i <= maxSize; i++) footerSizes.push(blankIfZero(summary?.sizes?.[String(i)] || 0))
  const footerRow = [...cols.map((c) => c.footer), '', ...footerSizes]

  const totalCols = labelColCount + 1 + maxSize

  // 標題 3 列(公司/報表名/製表日期),接著塞入搜尋條件(每條一列、整列 merge),再接段碼 header / 資料
  const M = filterLines.length
  const filterRowsAoa = filterLines.map((line) => {
    const arr = [line]
    while (arr.length < totalCols) arr.push('')
    return arr
  })
  const headerStartRow = 3 + M

  const aoa = [[companyName], ['庫存明細查詢(總計)'], [dateRow], ...filterRowsAoa, ...groupHeaderRows, ...dataRows, footerRow]

  const merges = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: totalCols - 1 } },
    ...Array.from({ length: M }, (_, i) => ({ s: { r: 3 + i, c: 0 }, e: { r: 3 + i, c: totalCols - 1 } })),
    ...(N > 1 ? Array.from({ length: labelColCount }, (_, c) => ({ s: { r: headerStartRow, c }, e: { r: headerStartRow + N - 1, c } })) : []),
  ]

  const colWidths = [...cols.map((c) => c.width), GROUP_CODE_COL_WIDTH, ...Array(maxSize).fill(SIZE_COL_WIDTH)]

  const freeze = { rows: headerStartRow + N, cols: 1 }

  const center = { horizontal: 'center', vertical: 'middle' }
  const leftMiddle = { horizontal: 'left', vertical: 'middle' }
  const rowStyles = {
    0: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
    1: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
    2: { font: { name: '微軟正黑體', size: 11 }, alignment: center, height: 18 },
  }
  for (let i = 0; i < M; i++) {
    rowStyles[3 + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: leftMiddle, height: 18 }
  }
  for (let i = 0; i < N; i++) {
    rowStyles[headerStartRow + i] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  }
  for (let i = 0; i < dataRows.length; i++) {
    rowStyles[headerStartRow + N + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
  }
  const lastRowIdx = headerStartRow + N + dataRows.length
  rowStyles[lastRowIdx] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  const fileName = customer ? `${customer.short_name || customer.name}庫存_${today}` : `庫存明細_${today}`

  return {
    aoa,
    merges,
    colWidths,
    freeze,
    rowStyles,
    fileName,
    sheetName: '庫存明細查詢(總計)',
  }
}
