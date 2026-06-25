import { modelCodeNaturalLess, sortItemsByModelCode } from '@/utils/modelCodeSort.js'

describe('modelCodeNaturalLess', () => {
  it('前綴相同時,首段數字按 int 比', () => {
    expect(modelCodeNaturalLess('GB1843', 'GB8210')).toBe(true)
    expect(modelCodeNaturalLess('GB8210', 'GB1843')).toBe(false)
  })

  it('尾段數字按 int 比 (避免字典序 "15" < "9")', () => {
    expect(modelCodeNaturalLess('GB8019-9', 'GB8019-15')).toBe(true)
    expect(modelCodeNaturalLess('GB8019-15', 'GB8019-9')).toBe(false)
  })

  it('首段數字相同時,看中段非「-」字串', () => {
    expect(modelCodeNaturalLess('GB8019', 'GB8019W')).toBe(true)
    expect(modelCodeNaturalLess('GB8019W', 'GB8019')).toBe(false)
  })

  it('完全相同回 false (a < b 不成立)', () => {
    expect(modelCodeNaturalLess('GB8019-15', 'GB8019-15')).toBe(false)
  })

  it('前綴不同時,字串字典序', () => {
    expect(modelCodeNaturalLess('A100', 'B100')).toBe(true)
    expect(modelCodeNaturalLess('GB100', 'N100')).toBe(true)
  })
})

describe('sortItemsByModelCode', () => {
  it('空陣列原樣回傳', () => {
    expect(sortItemsByModelCode([])).toEqual([])
  })

  it('非陣列原樣回傳', () => {
    expect(sortItemsByModelCode(null)).toBe(null)
    expect(sortItemsByModelCode(undefined)).toBe(undefined)
  })

  it('依 model_code 自然序排序', () => {
    const items = [{ _product: { model_code: 'GB8030-01' } }, { _product: { model_code: 'GB8019-15' } }, { _product: { model_code: 'GB8019-9' } }]
    const sorted = sortItemsByModelCode(items)
    expect(sorted.map((i) => i._product.model_code)).toEqual(['GB8019-9', 'GB8019-15', 'GB8030-01'])
  })

  it('空 model_code 排到最後,維持原順序', () => {
    const items = [
      { _id: 'a', _product: { model_code: 'GB100' } },
      { _id: 'b', _product: { model_code: '' } },
      { _id: 'c', _product: { model_code: 'GB050' } },
      { _id: 'd', _product: null },
    ]
    const sorted = sortItemsByModelCode(items)
    expect(sorted.map((i) => i._id)).toEqual(['c', 'a', 'b', 'd'])
  })

  it('同 model_code 維持原 index (穩定排序)', () => {
    const items = [
      { _id: 1, _product: { model_code: 'GB100' } },
      { _id: 2, _product: { model_code: 'GB100' } },
      { _id: 3, _product: { model_code: 'GB050' } },
      { _id: 4, _product: { model_code: 'GB100' } },
    ]
    const sorted = sortItemsByModelCode(items)
    expect(sorted.map((i) => i._id)).toEqual([3, 1, 2, 4])
  })

  it('支援自訂 getModelCode', () => {
    const items = [{ code: 'B' }, { code: 'A' }]
    const sorted = sortItemsByModelCode(items, (it) => it.code)
    expect(sorted.map((i) => i.code)).toEqual(['A', 'B'])
  })
})
