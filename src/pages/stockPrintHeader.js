// 廠商進退貨單列印 — 表頭 HTML 拼接(純函式,跟 Vue reactive 解耦)
// 從 stocks.vue 的 buildPrintHtml.headerHtml 抽出,讓 Vitest 可單測。
//
// 關鍵 invariant(對齊 shipmentPrintHeader.js 的踩雷規則):
//   stockNo 必須由呼叫端從 detail API 載入的獨立來源傳入,
//   **絕對不要**回頭去 items.value(列表快取)抓,否則 filter / 分頁排除目標筆時會印空白。
//
// 參數 ctx 結構:
//   {
//     stockNo:        string                          // 進退貨單號(來自 printStockNo ref)
//     stockDate:      string                          // YYYYMMDD
//     vendor:         { code, name } | null           // 進貨單只用廠商編號,不印地址/電話
//     branchCustomer: { code, name, phone1 } | undefined
//     fillPerson:     { name } | undefined            // 業務助理
//     closeMonth:     string                          // 入帳月份 YYYYMM
//     docType:        string                          // '廠商進退貨(進貨)' | '廠商進退貨(退貨)'
//     pageNum:        number                          // 當前頁碼
//     vendorStockNo:  string                          // 廠商單號(form.vendor_stock_no)
//   }
export function buildStockPrintHeaderHtml(ctx) {
  const { stockNo, stockDate, vendor, branchCustomer, fillPerson, closeMonth, docType, pageNum, vendorStockNo } = ctx

  const vendCode = vendor?.code ? `${vendor.code} ${vendor.name}` : ''
  const branchCode = branchCustomer?.code ? `${branchCustomer.code} ${branchCustomer.name}` : ''

  // 表頭欄位:廠商地址 / 廠商電話 / 交易方式(買斷/寄賣)**不印**(進貨紙本不需要,使用者澄清需求);
  // 廠商單號為可選欄位,沒值整格不渲染。
  const cells = []
  cells.push(`<div style="grid-column:span 3">進退貨單號: <b>${stockNo || ''}</b></div>`)
  cells.push(`<div>進退貨日期: <b>${stockDate || ''}</b></div>`)
  cells.push(`<div style="grid-column:span 3">廠商編號: <b>${vendCode}</b></div>`)
  cells.push(`<div>入帳月份: <b>${closeMonth || ''}</b></div>`)
  cells.push(`<div style="grid-column:span 3">進貨庫點: <b>${branchCode}</b></div>`)
  cells.push(`<div>庫點電話: <b>${branchCustomer?.phone1 || ''}</b></div>`)

  // 最後一行:業助 / [廠商單號?] / 第 N 頁(span 剩餘 col 到最右,text-align:right)
  // 不補空 div:讓第 N 頁的 cell 延伸吃完剩餘空間,文字 right-align 才會緊貼頁面右邊框
  cells.push(`<div>業務助理: <b>${fillPerson?.name || ''}</b></div>`)
  if (vendorStockNo) cells.push(`<div>廠商單號: <b>${vendorStockNo}</b></div>`)
  cells.push(`<div style="grid-column-end:-1; text-align:right"><b>第 ${pageNum} 頁</b></div>`)

  return `
      <div class="title">
        <div class="company">佳立特有限公司</div>
        <div class="doc-type">${docType}</div>
      </div>
      <div class="header-grid">
        ${cells.join('\n        ')}
      </div>`
}
