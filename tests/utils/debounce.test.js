import { vi } from 'vitest'
import { useDebouncedFn } from '@/utils/debounce.js'

describe('useDebouncedFn', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('延遲到指定時間後才執行', () => {
    const fn = vi.fn()
    const debounced = useDebouncedFn(fn, 100)
    debounced('a')
    vi.advanceTimersByTime(50)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(fn).toHaveBeenCalledWith('a')
  })

  it('連續呼叫只執行最後一次的 args', () => {
    const fn = vi.fn()
    const debounced = useDebouncedFn(fn, 100)
    debounced('a')
    vi.advanceTimersByTime(50)
    debounced('b')
    vi.advanceTimersByTime(50)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn).toHaveBeenCalledWith('b')
  })

  it('cancel() 後 timer 不會 fire', () => {
    const fn = vi.fn()
    const debounced = useDebouncedFn(fn, 100)
    debounced('a')
    vi.advanceTimersByTime(50)
    debounced.cancel()
    vi.advanceTimersByTime(200)
    expect(fn).not.toHaveBeenCalled()
  })

  it('cancel() 後再次呼叫,新 timer 仍正常 fire', () => {
    const fn = vi.fn()
    const debounced = useDebouncedFn(fn, 100)
    debounced('a')
    debounced.cancel()
    debounced('b')
    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn).toHaveBeenCalledWith('b')
  })

  it('cancel() 在沒有 pending timer 時也不會出錯', () => {
    const fn = vi.fn()
    const debounced = useDebouncedFn(fn, 100)
    expect(() => debounced.cancel()).not.toThrow()
    debounced('a')
    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledWith('a')
  })
})
