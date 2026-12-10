import { describe, expect, it, beforeEach } from 'vitest'

import { createEntry, exportEntries, listEntries, runAction } from '@/api/local-service'
import { allRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

function traverse(values: Partial<EntryRow>): EntryRow {
  return {
    id: 1,
    status: '待确认',
    pending: true,
    abnormal: false,
    '测站编号': 'FW-0417',
    '仪器型号': 'T2',
    '观测日期': '03/04/2026',
    '登记编号': 'FW-0417',
    '负责人': '',
    '生效版本': '',
    '附注': '',
    ...values,
  }
}

function sketch(values: Partial<EntryRow>): EntryRow {
  return {
    id: 1,
    status: '已确认',
    pending: false,
    abnormal: false,
    '草图名称': 'FW-0417 草图',
    '测区名称': '北岭',
    '绘制日期': '2026-04-03',
    '登记编号': 'FW-0417',
    '负责人': '',
    '生效版本': 'V1',
    '附注': '',
    ...values,
  }
}

function seed(traverseRows: EntryRow[], sketchRows: EntryRow[]) {
  saveRows('traverse_st', traverseRows)
  saveRows('sketchbook', sketchRows)
}

function freezeSignature(rows: EntryRow[]) {
  return JSON.stringify(rows)
}

function findRow(id: number) {
  return allRows()['traverse_st'].find((row) => Number(row.id) === id)!
}

describe('导线测站按观测日核对', () => {
  beforeEach(() => {
    seed([], [])
  })

  it('月日歧义的原填值在两个可能日期下都能找到，等待核定', () => {
    seed([traverse({})], [])
    const march = listEntries('traverse_st', { 观测日期: '2026-03-04' })
    expect(march.items.map((row) => row.id)).toEqual([1])
    const april = listEntries('traverse_st', { 观测日期: '2026-04-03' })
    expect(april.items.map((row) => row.id)).toEqual([1])
    expect(april.items[0].__review).toBe(true)
    expect(april.items[0].__status).toBe('待核')
    expect(march.items[0].观测日期).toBe('03/04/2026')
  })

  it('原值搜索照旧能找到记录', () => {
    seed([traverse({})], [])
    expect(listEntries('traverse_st', { 观测日期: '03/04/2026' }).total).toBe(1)
  })

  it('无效原填日期不计入任何一天，但按原值仍可找回', () => {
    seed([traverse({ 观测日期: '2026-04-030', 登记编号: 'FW-9900', 测站编号: 'FW-9900' })], [])
    expect(listEntries('traverse_st', { 观测日期: '2026-04-03' }).total).toBe(0)
    expect(listEntries('traverse_st', { 观测日期: '2026-03-04' }).total).toBe(0)
    expect(listEntries('traverse_st', {}).total).toBe(1)
    expect(listEntries('traverse_st', { 观测日期: '2026-04-030' }).total).toBe(1)
    expect(runAction('traverse_st', 1, '确认记录').ok).toBe(false)
  })

  it('日期明确的原单照常确认并导出', () => {
    seed([traverse({ 观测日期: '2026-04-03' })], [sketch({})])
    const before = listEntries('traverse_st', {})
    expect(before.items[0].__review).toBe(false)
    expect(runAction('traverse_st', 1, '确认记录').ok).toBe(true)
    const saved = findRow(1)
    expect(saved.status).toBe('已确认')
    expect(saved.核定观测日).toBe('2026-04-03')
    expect(saved.观测日期).toBe('2026-04-03')
    const csv = exportEntries('traverse_st', { 观测日期: '2026-04-03' }).content
    expect(csv).toContain('核定观测日')
    expect(csv).toContain('FW-0417')
  })

  it('唯一已确认的同号草图可直接作为办结依据', () => {
    seed([traverse({})], [
      sketch({ id: 1, status: '已确认', 绘制日期: '2026-04-03', 生效版本: 'V1' }),
      sketch({ id: 2, status: '待确认', 绘制日期: '2026-03-04', 生效版本: 'V3' }),
      sketch({ id: 3, status: '已确认', 绘制日期: '2026-03-04', 生效版本: 'V1', 登记编号: 'FW-0001' }),
    ])
    expect(runAction('traverse_st', 1, '确认记录').ok).toBe(true)
    const saved = findRow(1)
    expect(saved.核定观测日).toBe('2026-04-03')
    expect(saved.草图版本).toBe('V1')
    expect(saved.观测日期).toBe('03/04/2026')
  })

  it('同号草图都未确认时，回到原单可明确核定日期后办结', () => {
    seed([traverse({})], [sketch({ id: 1, status: '待确认', 绘制日期: '2026-04-03' })])
    expect(runAction('traverse_st', 1, '确认记录').ok).toBe(false)
    expect(runAction('traverse_st', 1, '确认记录', { day: '2026-04-03' }).ok).toBe(true)
    expect(findRow(1).核定观测日).toBe('2026-04-03')
  })

  it('两张同号草图支持不同日期时必须明确版本与日期', () => {
    seed([traverse({})], [
      sketch({ id: 1, status: '已确认', 绘制日期: '2026-04-03', 生效版本: 'V1' }),
      sketch({ id: 2, status: '已确认', 绘制日期: '2026-03-04', 生效版本: 'V3' }),
    ])
    expect(runAction('traverse_st', 1, '确认记录').ok).toBe(false)
    expect(runAction('traverse_st', 1, '确认记录', { day: '2026-04-03' }).ok).toBe(false)
    expect(runAction('traverse_st', 1, '确认记录', { day: '2026-03-04', version: 'V3' }).ok).toBe(true)
    const saved = findRow(1)
    expect(saved.核定观测日).toBe('2026-03-04')
    expect(saved.草图版本).toBe('V3')
    expect(saved.草图登记编号).toBe('FW-0417')
    expect(saved.观测日期).toBe('03/04/2026')
  })

  it('核定后只进入核定当天的正式清单', () => {
    seed([traverse({})], [
      sketch({ id: 1, status: '已确认', 绘制日期: '2026-04-03', 生效版本: 'V1' }),
      sketch({ id: 2, status: '已确认', 绘制日期: '2026-03-04', 生效版本: 'V3' }),
    ])
    runAction('traverse_st', 1, '确认记录', { day: '2026-03-04', version: 'V3' })
    const march = exportEntries('traverse_st', { 观测日期: '2026-03-04' }).content
    const april = exportEntries('traverse_st', { 观测日期: '2026-04-03' }).content
    expect(march).toContain('FW-0417')
    expect(april).not.toContain('FW-0417')
  })

  it('待核记录不进入任一天的正式清单', () => {
    seed([traverse({})], [])
    expect(exportEntries('traverse_st', { 观测日期: '2026-04-03' }).content).not.toContain('FW-0417')
    expect(exportEntries('traverse_st', { 观测日期: '2026-03-04' }).content).not.toContain('FW-0417')
  })

  it('核对期间原草图保持原样', () => {
    const sketchRows = [
      sketch({ id: 1, status: '已确认', 绘制日期: '2026-04-03', 生效版本: 'V1' }),
      sketch({ id: 2, status: '已确认', 绘制日期: '2026-03-04', 生效版本: 'V3' }),
    ]
    seed([traverse({})], sketchRows)
    const before = freezeSignature(allRows()['sketchbook'])
    runAction('traverse_st', 1, '确认记录', { day: '2026-03-04', version: 'V3' })
    expect(freezeSignature(allRows()['sketchbook'])).toBe(before)
  })

  it('按原值导出时能找回原单，但不进当天清单', () => {
    seed([traverse({})], [])
    expect(exportEntries('traverse_st', { 观测日期: '03/04/2026' }).content).not.toContain('FW-0417')
    // 原填值本身也是两个可能日期之一时，按原值找回原单本身仍可导出。
    seed([traverse({ 观测日期: '03/04/2026' })], [
      sketch({ id: 1, status: '已确认', 绘制日期: '2026-04-03', 生效版本: 'V1' }),
    ])
    runAction('traverse_st', 1, '确认记录')
    const csv = exportEntries('traverse_st', { 观测日期: '03/04/2026' }).content
    expect(csv).toContain('FW-0417')
    expect(csv).toContain('2026-04-03')
  })

  it('登记的歧义日期记录同样等待核定', () => {
    const result = createEntry('traverse_st', {
      '测站编号': 'FW-1000',
      '仪器型号': 'T2',
      '观测日期': '03/04/2026',
      登记编号: 'FW-1000',
    })
    expect(result.ok).toBe(true)
    const created = allRows()['traverse_st'].find((row) => row['测站编号'] === 'FW-1000')!
    // 落盘状态保持登记流程的草稿；列表上按候选日期显示为待核，不进入正式清单。
    expect(created.status).toBe('草稿')
    expect(created.核定观测日).toBeUndefined()
    expect(listEntries('traverse_st', { 观测日期: '2026-04-03' }).items[0].__status).toBe('待核')
  })
})
