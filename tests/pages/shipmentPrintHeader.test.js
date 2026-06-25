import { buildPrintHeaderHtml } from '@/pages/shipmentPrintHeader.js'

const baseCtx = {
  shipmentNo: 'SYY2026050092',
  shipmentDate: '20260519',
  customer: {
    code: '406511',
    name: 'VIVI',
    shipping_address: '台中市南屯區大正街79號',
    billing_address: '台中市南屯區大正街79號',
    phone1: '0928340331',
  },
  branchCustomer: {
    shipping_address: '台北市大安區基隆路二段209巷12號1樓',
    phone1: '02-87326996',
  },
  admin: { name: '陳美芬' },
  salesman: { name: '王業務' },
  closeMonth: '202605',
  docType: '出貨單(出貨)',
  pageNum: 1,
}

describe('buildPrintHeaderHtml — 出貨單列印表頭', () => {
  describe('regression: 列印單號來源獨立於列表快取 (2026-05-22 bug fix)', () => {
    it('shipmentNo 直接被塞進「出貨單號:」格,不依賴外部 lookup', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('出貨單號: <b>SYY2026050092</b>')
    })

    it('呼叫端傳什麼就印什麼,不可能因為「items.value 不含目標筆」而消失', () => {
      // 模擬原 bug 情境:items.value (列表快取) 不含目標筆,
      // 但 printShipmentNo (從 detail API 載入) 仍有正確值。
      // 純函式只看傳入的 shipmentNo,不會踩 items.value 雷。
      const html = buildPrintHeaderHtml({ ...baseCtx, shipmentNo: 'SYY2026050092' })
      expect(html).toContain('SYY2026050092')
      // 並未 import 或讀取任何外部 state
    })

    it('shipmentNo 空字串時保留空 <b></b> (等同舊行為,不會 crash)', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, shipmentNo: '' })
      expect(html).toContain('出貨單號: <b></b>')
    })

    it('shipmentNo undefined 時 fallback 為空', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, shipmentNo: undefined })
      expect(html).toContain('出貨單號: <b></b>')
    })
  })

  describe('Happy path — 所有欄位正常顯示', () => {
    it('客戶編號顯示「code name」格式', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('客戶編號: <b>406511 VIVI</b>')
    })

    it('出貨日期 / 入帳月份顯示', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('出貨日期: <b>20260519</b>')
      expect(html).toContain('入帳月份: <b>202605</b>')
    })

    it('送貨地址優先用 shipping_address', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('送貨地址: <b>台中市南屯區大正街79號</b>')
    })

    it('業務人員 / 業務助理顯示 name', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('業務人員: <b>王業務</b>')
      expect(html).toContain('業務助理: <b>陳美芬</b>')
    })

    it('出貨地址 / 出貨電話來自 branchCustomer', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('出貨地址: <b>台北市大安區基隆路二段209巷12號1樓</b>')
      expect(html).toContain('出貨電話: <b>02-87326996</b>')
    })

    it('pageNum 顯示在右下', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, pageNum: 3 })
      expect(html).toContain('第 3 頁')
    })
  })

  describe('邊界 — 空值與 null', () => {
    it('customer null:客戶編號 / 送貨地址 / 客戶電話皆空', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, customer: null })
      expect(html).toContain('客戶編號: <b></b>')
      expect(html).toContain('送貨地址: <b></b>')
      expect(html).toContain('客戶電話: <b></b>')
    })

    it('customer 無 shipping_address 時 fallback 用 billing_address', () => {
      const html = buildPrintHeaderHtml({
        ...baseCtx,
        customer: { code: '1', name: 'A', shipping_address: '', billing_address: '備用地址', phone1: '' },
      })
      expect(html).toContain('送貨地址: <b>備用地址</b>')
    })

    it('branchCustomer undefined:出貨地址 / 出貨電話皆空', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, branchCustomer: undefined })
      expect(html).toContain('出貨地址: <b></b>')
      expect(html).toContain('出貨電話: <b></b>')
    })

    it('admin / salesman undefined:業助 / 業務皆空', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, admin: undefined, salesman: undefined })
      expect(html).toContain('業務人員: <b></b>')
      expect(html).toContain('業務助理: <b></b>')
    })

    it('closeMonth / shipmentDate 空時顯示空 <b></b>', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, closeMonth: '', shipmentDate: '' })
      expect(html).toContain('出貨日期: <b></b>')
      expect(html).toContain('入帳月份: <b></b>')
    })
  })

  describe('docType 切換 — 出貨 / 退貨', () => {
    it('出貨模式', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, docType: '出貨單(出貨)' })
      expect(html).toContain('<div class="doc-type">出貨單(出貨)</div>')
    })

    it('退貨模式', () => {
      const html = buildPrintHeaderHtml({ ...baseCtx, docType: '出貨單(退貨)' })
      expect(html).toContain('<div class="doc-type">出貨單(退貨)</div>')
    })
  })

  describe('整體結構', () => {
    it('包含 .title / .company / .header-grid', () => {
      const html = buildPrintHeaderHtml(baseCtx)
      expect(html).toContain('<div class="title">')
      expect(html).toContain('<div class="company">佳立特有限公司</div>')
      expect(html).toContain('<div class="header-grid">')
    })
  })
})
