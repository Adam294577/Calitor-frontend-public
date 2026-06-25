import { groupDetailRowsByKind } from '@/pages/productInOutSummaryGroup.js'

const mkShipment = (overrides) => ({
  kind: 'shipment',
  kind_label: '出貨',
  doc_no: '',
  branch_code: '',
  branch_name: '',
  sizes: {},
  total_qty: 0,
  unit_price: 0,
  vendor_code: '',
  vendor_name: '',
  doc_date: '20260520',
  modified_date: '20260520',
  modified_by: '',
  is_return: false,
  ...overrides,
})

describe('groupDetailRowsByKind', () => {
  describe('regression: 出貨退貨應抵掉出貨合計 (2026-05-26 bug fix)', () => {
    it('當後端把退貨 qty 回傳為負值,合計列正確相減', () => {
      // 截圖情境:size 36 號 normal 出貨多筆共 +7 雙、退貨列 -1 雙。
      const rows = [
        mkShipment({ doc_no: 'SP02250004001', sizes: { 36: 7 }, total_qty: 7 }),
        mkShipment({ doc_no: 'SP02250004002', is_return: true, sizes: { 36: -1 }, total_qty: -1 }),
      ]

      const out = groupDetailRowsByKind(rows)

      // 兩筆 data 列 + 1 筆 summary 列
      expect(out).toHaveLength(3)
      expect(out[0]._type).toBe('data')
      expect(out[1]._type).toBe('data')
      expect(out[2]._type).toBe('summary')

      // 出貨合計 = 7 + (-1) = 6
      expect(out[2].total_qty).toBe(6)
      expect(out[2].sizes['36']).toBe(6)
      expect(out[2].kind).toBe('shipment')
      expect(out[2].kind_label).toBe('出貨')
    })

    it('銷貨退貨同樣自然抵掉合計', () => {
      const rows = [
        { ...mkShipment({ doc_no: 'XS02250003001', sizes: { 36: 1 }, total_qty: 1 }), kind: 'retail_sell', kind_label: '銷貨' },
        {
          ...mkShipment({
            doc_no: 'XS02250003002',
            is_return: true,
            sizes: { 36: -1 },
            total_qty: -1,
          }),
          kind: 'retail_sell',
          kind_label: '銷貨',
        },
      ]

      const out = groupDetailRowsByKind(rows)
      const summary = out.find((r) => r._type === 'summary')
      expect(summary.total_qty).toBe(0)
      expect(summary.sizes['36']).toBe(0)
    })
  })

  describe('既有行為:正常多筆 + 多 kind 分組', () => {
    it('不同 kind 各自累積合計,kind 間不互相影響', () => {
      const rows = [
        { ...mkShipment(), kind: 'stock', kind_label: '進貨', sizes: { 36: 7 }, total_qty: 7 },
        { ...mkShipment(), sizes: { 36: 1, 37: 2 }, total_qty: 3 },
        { ...mkShipment(), sizes: { 36: 4 }, total_qty: 4 },
      ]

      const out = groupDetailRowsByKind(rows)
      const stockSummary = out.find((r) => r._type === 'summary' && r.kind === 'stock')
      const shipmentSummary = out.find((r) => r._type === 'summary' && r.kind === 'shipment')

      expect(stockSummary.total_qty).toBe(7)
      expect(stockSummary.sizes).toEqual({ 36: 7 })
      expect(shipmentSummary.total_qty).toBe(7)
      expect(shipmentSummary.sizes).toEqual({ 36: 5, 37: 2 })
    })

    it('data 列保留 is_return 旗標,讓前端模板能套用淡紅色樣式', () => {
      const rows = [mkShipment({ is_return: true, sizes: { 36: -1 }, total_qty: -1 })]

      const out = groupDetailRowsByKind(rows)
      const dataRow = out.find((r) => r._type === 'data')
      expect(dataRow.is_return).toBe(true)
    })

    it('空輸入回傳空陣列', () => {
      expect(groupDetailRowsByKind([])).toEqual([])
    })
  })
})
