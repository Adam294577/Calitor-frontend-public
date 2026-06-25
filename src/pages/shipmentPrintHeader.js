// 出貨單列印 — 表頭 HTML 拼接(純函式,跟 Vue reactive 解耦)
// 從 shipments.vue 的 buildPrintHtml.headerHtml 抽出,讓 Vitest 可單測。
//
// 關鍵 invariant(2026-05-22 bug fix):
//   shipmentNo 必須由呼叫端從 detail API 載入的獨立來源傳入,
//   **絕對不要**回頭去 items.value(列表快取)抓,否則 filter / 分頁排除目標筆時會印空白。
//
// 參數 ctx 結構:
//   {
//     shipmentNo:     string                          // 出貨單號(來自 printShipmentNo ref)
//     shipmentDate:   string                          // YYYYMMDD
//     customer:       { code, name, shipping_address, billing_address, phone1 } | null
//     branchCustomer: { shipping_address, phone1 } | undefined
//     admin:          { name } | undefined            // 業務助理
//     salesman:       { name } | undefined            // 業務人員
//     closeMonth:     string                          // 入帳月份 YYYYMM
//     docType:        string                          // '出貨單(出貨)' | '出貨單(退貨)'
//     pageNum:        number                          // 當前頁碼
//   }
export function buildPrintHeaderHtml(ctx) {
  const { shipmentNo, shipmentDate, customer, branchCustomer, admin, salesman, closeMonth, docType, pageNum } = ctx

  const custCode = customer?.code ? `${customer.code} ${customer.name}` : ''

  return `
      <div class="title">
        <div class="company">佳立特有限公司</div>
        <div class="doc-type">${docType}</div>
      </div>
      <div class="header-grid">
        <div style="grid-column:span 3">出貨單號: <b>${shipmentNo || ''}</b></div>
        <div>出貨日期: <b>${shipmentDate || ''}</b></div>
        <div style="grid-column:span 3">客戶編號: <b>${custCode}</b></div>
        <div>入帳月份: <b>${closeMonth || ''}</b></div>
        <div style="grid-column:span 4">送貨地址: <b>${customer?.shipping_address || customer?.billing_address || ''}</b></div>
        <div style="grid-column:span 4">出貨地址: <b>${branchCustomer?.shipping_address || ''}</b></div>
        <div>出貨電話: <b>${branchCustomer?.phone1 || ''}</b></div>
        <div>客戶電話: <b>${customer?.phone1 || ''}</b></div>
        <div></div>
        <div></div>
        <div>業務人員: <b>${salesman?.name || ''}</b></div>
        <div>業務助理: <b>${admin?.name || ''}</b></div>
        <div></div>
        <div style="text-align:right"><b>第 ${pageNum} 頁</b></div>
      </div>`
}
