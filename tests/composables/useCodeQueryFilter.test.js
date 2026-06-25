import { vi } from 'vitest'
import { ref } from 'vue'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter.js'

const sampleVendors = [
  { id: 715, code: '715', name: '甲商' },
  { id: 670, code: '670', name: '乙商' },
  { id: 935, code: '935', name: '丙商' },
]

describe('useCodeQueryFilter', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('filterMethod 過 debounce 時間後設定 query', () => {
    const source = ref(sampleVendors)
    const { query, filterMethod } = useCodeQueryFilter(source)
    filterMethod('9')
    vi.advanceTimersByTime(50)
    expect(query.value).toBe('')
    vi.advanceTimersByTime(150)
    expect(query.value).toBe('9')
  })

  it('displayed 依 query 過濾(空 query 回全部、非空 query 篩 code/name)', () => {
    const source = ref(sampleVendors)
    const { displayed, filterMethod } = useCodeQueryFilter(source)
    expect(displayed.value).toHaveLength(3)
    filterMethod('935')
    vi.advanceTimersByTime(200)
    expect(displayed.value).toEqual([{ id: 935, code: '935', name: '丙商' }])
  })

  // 真因 regression test:模擬 ":key remount 跳過 close lifecycle" 的場景
  // 員工 log 證實:filterMethod 已 fire、query 已設值,然後 form 被替換(editingId 變)
  // 此時 onVisibleChange(false) 從未被 emit(被 unmount 跳過了),
  // page 端需透過 reset() 主動清掉 query + cancel pending timer
  it('reset() 立刻清 query 並 cancel pending debounce', () => {
    const source = ref(sampleVendors)
    const { query, filterMethod, reset } = useCodeQueryFilter(source)

    // user 打字 "935" 並等過 debounce — 模擬 log 內的最後狀態
    filterMethod('935')
    vi.advanceTimersByTime(200)
    expect(query.value).toBe('935')

    // 此時還有 user 繼續打的下一字,debounce 剛排程,還沒 fire
    filterMethod('9355')
    vi.advanceTimersByTime(50) // 還沒過 debounce

    // 切筆觸發 reset()(模擬 openEdit 的 _openEdit 前主動 reset)
    reset()
    expect(query.value).toBe('')

    // pending 的 9355 debounce 必須被 cancel,不能在切筆後又把 query 設回非空
    vi.advanceTimersByTime(500)
    expect(query.value).toBe('')
  })

  it('reset() 後 filterMethod 仍正常運作', () => {
    const source = ref(sampleVendors)
    const { query, filterMethod, reset } = useCodeQueryFilter(source)
    filterMethod('935')
    vi.advanceTimersByTime(200)
    reset()
    filterMethod('670')
    vi.advanceTimersByTime(200)
    expect(query.value).toBe('670')
  })

  it('onVisibleChange(false) 等同 reset(cancel pending + 清 query)', () => {
    const source = ref(sampleVendors)
    const { query, filterMethod, onVisibleChange } = useCodeQueryFilter(source)

    filterMethod('935')
    vi.advanceTimersByTime(50) // 還沒過 debounce
    onVisibleChange(false)
    expect(query.value).toBe('')
    vi.advanceTimersByTime(500)
    // pending timer 必須被 cancel,不能把 query 設回 "935"
    expect(query.value).toBe('')
  })

  it('onVisibleChange(true) 不動 query(維持原狀,讓使用者打字搜尋有意義)', () => {
    const source = ref(sampleVendors)
    const { query, filterMethod, onVisibleChange } = useCodeQueryFilter(source)
    filterMethod('935')
    vi.advanceTimersByTime(200)
    expect(query.value).toBe('935')
    onVisibleChange(true)
    expect(query.value).toBe('935')
  })
})
