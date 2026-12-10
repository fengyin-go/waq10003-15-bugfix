import { describe, expect, it } from 'vitest'

import { readDate, verifiedDayOf, formatDays } from '@/domain/dates'

describe('日期原值读取', () => {
  it('标准日期只归属一天', () => {
    const reading = readDate('2026-03-04')
    expect(reading.valid).toBe(true)
    expect(reading.days).toEqual(['2026-03-04'])
    expect(reading.ambiguous).toBe(false)
  })

  it('斜杠月日写法保留两个可能日期', () => {
    const reading = readDate('03/04/2026')
    expect(reading.days).toEqual(['2026-03-04', '2026-04-03'])
    expect(reading.ambiguous).toBe(true)
  })

  it('月或日大于 12 时斜杠写法没有歧义', () => {
    const reading = readDate('13/04/2026')
    expect(reading.days).toEqual(['2026-04-13'])
    expect(reading.ambiguous).toBe(false)
  })

  it('日历上不存在的日期判为无效', () => {
    expect(readDate('2026-04-030').valid).toBe(false)
    expect(readDate('2026-02-30').valid).toBe(false)
    expect(readDate('abc').valid).toBe(false)
    expect(readDate('').valid).toBe(false)
  })

  it('已核定日期按单一日期读取', () => {
    expect(verifiedDayOf('2026-04-03')).toBe('2026-04-03')
    expect(verifiedDayOf('')).toBe('')
    expect(readDate('03/04/2026').days).toEqual(['2026-03-04', '2026-04-03'])
  })

  it('日期展示保留两个候选', () => {
    expect(formatDays(['2026-03-04', '2026-04-03'])).toBe('2026-03-04 或 2026-04-03')
  })
})
