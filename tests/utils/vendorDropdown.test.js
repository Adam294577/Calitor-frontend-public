import { computeDropdownVendors } from '@/utils/vendorDropdown.js'

const v = (id, name = `v${id}`) => ({ id, code: String(id), name })

describe('computeDropdownVendors', () => {
  it('已選 id 都在 displayed 內 → 原樣回傳,不重覆', () => {
    const all = [v(715), v(670), v(935)]
    const displayed = [v(715), v(670)]
    const result = computeDropdownVendors(displayed, all, [715, 670])
    expect(result).toEqual([v(715), v(670)])
  })

  it('已選 id 不在 displayed,但在 allVendors → 補回(附加尾端,保留 displayed 原順序)', () => {
    const all = [v(715), v(670), v(935)]
    const displayed = [v(935)] // 例:query="935",只剩 935 符合
    const result = computeDropdownVendors(displayed, all, [670]) // 但已選 670
    expect(result).toEqual([v(935), v(670)])
  })

  it('已選 id 不在 allVendors(被刪/失效) → 不補,保留 displayed 原樣', () => {
    const all = [v(715), v(670)]
    const displayed = [v(715)]
    const result = computeDropdownVendors(displayed, all, [999]) // 999 已被刪
    expect(result).toEqual([v(715)])
  })

  it('selectedIds 含 null / undefined / 重覆 → 正確去除空值與去重', () => {
    const all = [v(715), v(670), v(935)]
    const displayed = [v(935)]
    const result = computeDropdownVendors(displayed, all, [670, null, undefined, 670, 715])
    expect(result).toEqual([v(935), v(670), v(715)])
  })

  it('displayed 為空 + 全部 selectedIds 都在 allVendors → output 全是 miss', () => {
    const all = [v(715), v(670), v(935)]
    const displayed = []
    const result = computeDropdownVendors(displayed, all, [715, 935])
    expect(result).toEqual([v(715), v(935)])
  })

  it('selectedIds 全空 → 與 displayed 等同', () => {
    const all = [v(715), v(670), v(935)]
    const displayed = [v(715), v(670)]
    expect(computeDropdownVendors(displayed, all, [])).toEqual(displayed)
    expect(computeDropdownVendors(displayed, all, [null, null])).toEqual(displayed)
  })

  it('input 都是空陣列 → 回空陣列', () => {
    expect(computeDropdownVendors([], [], [])).toEqual([])
  })
})
