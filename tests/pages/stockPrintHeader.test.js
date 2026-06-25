import { buildStockPrintHeaderHtml } from '@/pages/stockPrintHeader.js'

const baseCtx = {
  stockNo: 'PYY2026060087',
  stockDate: '20260603',
  vendor: { code: '5401', name: '勝家鞋業' },
  branchCustomer: {
    code: '01',
    name: '台北總店',
    phone1: '02-87326996',
  },
  fillPerson: { name: '陳美芬' },
  closeMonth: '202606',
  docType: '廠商進退貨(進貨)',
  pageNum: 1,
  vendorStockNo: 'V20260601-3',
}

describe('buildStockPrintHeaderHtml — 廠商進退貨列印表頭', () => {
  describe('regression: 列印單號來源獨立於列表快取', () => {
    it('stockNo 直接被塞進「進退貨單號:」格,不依賴外部 lookup', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('進退貨單號: <b>PYY2026060087</b>')
    })

    it('stockNo 空字串時保留空 <b></b>', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, stockNo: '' })
      expect(html).toContain('進退貨單號: <b></b>')
    })

    it('stockNo undefined 時 fallback 為空', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, stockNo: undefined })
      expect(html).toContain('進退貨單號: <b></b>')
    })
  })

  describe('Happy path — 所有欄位正常顯示', () => {
    it('廠商編號顯示「code name」格式', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('廠商編號: <b>5401 勝家鞋業</b>')
    })

    it('進退貨日期 / 入帳月份顯示', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('進退貨日期: <b>20260603</b>')
      expect(html).toContain('入帳月份: <b>202606</b>')
    })

    it('進貨庫點顯示「code name」格式', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('進貨庫點: <b>01 台北總店</b>')
    })

    it('庫點電話顯示', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('庫點電話: <b>02-87326996</b>')
    })

    it('廠商單號顯示', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('廠商單號: <b>V20260601-3</b>')
    })

    it('業務助理顯示 name', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('業務助理: <b>陳美芬</b>')
    })

    it('pageNum 顯示在右下', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, pageNum: 3 })
      expect(html).toContain('第 3 頁')
    })
  })

  describe('廠商地址 / 廠商電話 / 交易方式 — 進貨不印此三欄位', () => {
    it('即使 vendor 帶完整 company_address / invoice_address / phone1,結果中都不含「廠商地址:」「廠商電話:」', () => {
      const html = buildStockPrintHeaderHtml({
        ...baseCtx,
        vendor: {
          code: '5401',
          name: '勝家鞋業',
          company_address: '台中市西屯區工業區一路100號',
          invoice_address: '台中市西屯區工業區一路100號',
          phone1: '04-23123456',
        },
      })
      expect(html).not.toContain('廠商地址:')
      expect(html).not.toContain('廠商電話:')
    })

    it('vendor null 時也不會出現「廠商地址:」「廠商電話:」', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, vendor: null })
      expect(html).not.toContain('廠商地址:')
      expect(html).not.toContain('廠商電話:')
    })

    it('不會出現「交易方式:」(進貨紙本不需要買斷/寄賣)', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).not.toContain('交易方式:')
    })
  })

  describe('邊界 — 空值與 null', () => {
    it('vendor null:廠商編號保留(空值)', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, vendor: null })
      expect(html).toContain('廠商編號: <b></b>')
    })

    it('branchCustomer undefined:進貨庫點 / 庫點電話為核心欄位仍顯示空值', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, branchCustomer: undefined })
      expect(html).toContain('進貨庫點: <b></b>')
      expect(html).toContain('庫點電話: <b></b>')
    })

    it('fillPerson undefined:業務助理為核心欄位仍顯示空值', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, fillPerson: undefined })
      expect(html).toContain('業務助理: <b></b>')
    })

    it('closeMonth / stockDate 空時顯示空 <b></b>', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, closeMonth: '', stockDate: '' })
      expect(html).toContain('進退貨日期: <b></b>')
      expect(html).toContain('入帳月份: <b></b>')
    })

    it('vendorStockNo 空時整格不渲染', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, vendorStockNo: '' })
      expect(html).not.toContain('廠商單號:')
    })
  })

  describe('「第 N 頁」用 grid-column-end:-1 緊貼右邊框', () => {
    it('用 grid-column-end:-1 + text-align:right(讓 cell span 到最後一條 grid line,文字靠最右)', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, vendorStockNo: '', pageNum: 1 })
      expect(html).toContain('grid-column-end:-1; text-align:right"><b>第 1 頁</b>')
    })

    it('有廠商單號時也用同樣 style(廠商單號 col 2,第 N 頁 span col 3-4)', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('grid-column-end:-1; text-align:right"><b>第 1 頁</b>')
      expect(html).toContain('廠商單號: <b>V20260601-3</b>')
    })

    it('「第 N 頁」總是 cells 陣列最後一個 div', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, pageNum: 2 })
      const pageMarker = '<b>第 2 頁</b>'
      const lastClose = html.lastIndexOf('</div>')
      expect(html.indexOf(pageMarker)).toBeGreaterThan(html.lastIndexOf('業務助理:'))
      expect(html.indexOf(pageMarker)).toBeLessThan(lastClose)
    })
  })

  describe('docType 切換 — 進貨 / 退貨', () => {
    it('進貨模式', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, docType: '廠商進退貨(進貨)' })
      expect(html).toContain('<div class="doc-type">廠商進退貨(進貨)</div>')
    })

    it('退貨模式', () => {
      const html = buildStockPrintHeaderHtml({ ...baseCtx, docType: '廠商進退貨(退貨)' })
      expect(html).toContain('<div class="doc-type">廠商進退貨(退貨)</div>')
    })
  })

  describe('整體結構', () => {
    it('包含 .title / .company / .header-grid', () => {
      const html = buildStockPrintHeaderHtml(baseCtx)
      expect(html).toContain('<div class="title">')
      expect(html).toContain('<div class="company">佳立特有限公司</div>')
      expect(html).toContain('<div class="header-grid">')
    })
  })
})
