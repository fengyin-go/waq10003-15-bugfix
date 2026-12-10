import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  PENDING_REVIEW_STATUS,
  SKETCH_FIELD,
  SKETCH_ID_FIELD,
  SKETCH_ID_SOURCE_FIELD,
  SKETCH_SOURCE,
  SKETCH_VERSION_FIELD,
  VERIFIED_DAY_FIELD,
  candidateDays,
  checkConfirmation,
  matchingSketches,
  needsReview,
  type ConfirmationCheck,
  type SketchCandidate,
} from '@/domain/traverse_st'
import { readDate, verifiedDayOf } from '@/domain/dates'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

// 核对观测日时给原单附加的展示字段；不落盘，也不参与列筛选。
const REVIEW_FLAG = '__review'
const REVIEW_DAYS = '__reviewDays'
const OBSERVATION_DAYS = '_days'
const DISPLAY_STATUS = '__status'

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) => pairs.every(([field, value]) => matchesField(row, field, value.trim())))
}

function matchesField(row: EntryRow, field: string, value: string): boolean {
  if (field === '观测日期' && OBSERVATION_DAYS in row) {
    // 观测日按日期语义匹配：旧记录的月日歧义下两个日期都算命中；
    // 2026-04-030 这类无效值既不是任何一天，也不会靠字符串包含混进当天清单，
    // 但按原值检索仍能找回原单。
    const wanted = readDate(value)
    if (wanted.valid) {
      const days = String(row[OBSERVATION_DAYS] ?? '').split(' ').filter(Boolean)
      return days.some((day) => wanted.days.includes(day))
    }
  }
  return String(row[field] ?? '').includes(value)
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(hydrate(key, listRows(key)), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

function hydrate(key: string, rows: EntryRow[]): EntryRow[] {
  if (key !== 'traverse_st') return rows
  const sketchIndex = sketchesOf(SKETCH_SOURCE)
  return rows.map((row) => hydrateTraverse(row, sketchIndex))
}

function hydrateTraverse(row: EntryRow, sketchIndex: Map<string, EntryRow[]>): EntryRow {
  const verified = verifiedDayOf(row[VERIFIED_DAY_FIELD])
  if (verified) {
    return {
      ...row,
      [OBSERVATION_DAYS]: verified,
      [REVIEW_FLAG]: false,
      [REVIEW_DAYS]: verified,
    }
  }
  const sketches = sketchesFor(row, sketchIndex)
  const days = candidateDays(row)
  const review = needsReview(row)
  return {
    ...row,
    [OBSERVATION_DAYS]: days.join(' '),
    [REVIEW_FLAG]: review,
    [REVIEW_DAYS]: days.join(' '),
    // 待核只是列表上显示的核对状态，核对期间不落盘，原值与已存状态保持原样。
    ...(review ? { [DISPLAY_STATUS]: PENDING_REVIEW_STATUS } : {}),
  }
}

/** 同号草图按登记编号建索引：几千张历史草图时，原单核对不必逐张扫描。 */
let sketchIndexCache: { rows: EntryRow[]; index: Map<string, EntryRow[]> } | null = null

function sketchesOf(key: string): Map<string, EntryRow[]> {
  const rows = listRows(key)
  // saveRows 换的是数组引用，引用未变就不必重建索引。
  if (sketchIndexCache && sketchIndexCache.rows === rows) return sketchIndexCache.index
  const index = indexSketches(rows)
  sketchIndexCache = { rows, index }
  return index
}

function indexSketches(sketchRows: EntryRow[]): Map<string, EntryRow[]> {
  const index = new Map<string, EntryRow[]>()
  for (const sketch of sketchRows) {
    const registration = String(sketch[SKETCH_ID_SOURCE_FIELD] ?? '').trim()
    if (!registration) continue
    const bucket = index.get(registration)
    if (bucket) bucket.push(sketch)
    else index.set(registration, [sketch])
  }
  return index
}

/** 与同号草图比对：只取同号草图，几千张历史草图里按索引取，不逐张扫描。 */
function sketchesFor(row: EntryRow, sketchIndex: Map<string, EntryRow[]>): SketchCandidate[] {
  const registration = String(row[SKETCH_ID_FIELD] || row['登记编号'] || '').trim()
  if (!registration) return []
  return matchingSketches(row, sketchIndex.get(registration) ?? [])
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export type ActionOptions = {
  /** 值班员明确选择的观测日。 */
  day?: string
  /** 值班员明确选择的草图版本。 */
  version?: string
}

/** 原单的日期依据：能否直接办结、是否需要值班员核定，或原值本身不可用。 */
export type ConfirmationPlan = {
  kind: 'direct' | 'choose' | 'error'
  days: string[]
  sketches: SketchCandidate[]
  message: string
}

export function confirmationPlan(key: string, id: number): ConfirmationPlan {
  const blank: ConfirmationPlan = { kind: 'direct', days: [], sketches: [], message: '' }
  if (key !== 'traverse_st') return blank
  const row = listRows(key).find((item) => Number(item.id) === Number(id))
  if (!row) return blank
  const sketches = sketchesFor(row, sketchesOf(SKETCH_SOURCE))
  const check = checkConfirmation(row, sketches)
  if (check.ok) return { ...blank, sketches }
  const days = candidateDays(row)
  return {
    // 只有原值有月日歧义、需要按同号草图核定的记录才弹核定窗口；
    // 原值本身不可用（空值、无效日期）直接报错，不能靠点选蒙混办结。
    kind: days.length ? 'choose' : 'error',
    days,
    sketches,
    message: check.message,
  }
}

export function runAction(key: string, id: number, action: string, options: ActionOptions = {}): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }

  let basis: Partial<EntryRow> = {}
  if (key === 'traverse_st' && action === '确认记录') {
    const check: ConfirmationCheck = checkConfirmation(
      rows[index],
      sketchesFor(rows[index], sketchesOf(SKETCH_SOURCE)),
      options.day,
      options.version,
    )
    if (!check.ok) return { ok: false, message: check.message }
    basis = {
      [VERIFIED_DAY_FIELD]: check.day ?? '',
      [SKETCH_ID_FIELD]: check.sketchId ?? '',
      [SKETCH_VERSION_FIELD]: check.sketchVersion ?? '',
      [SKETCH_FIELD]: check.sketchVersion ? `${check.sketchId} ${check.sketchVersion}` : '',
    }
  }

  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    ...basis,
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function extraColumns(key: string): string[] {
  return key === 'traverse_st' ? [VERIFIED_DAY_FIELD, SKETCH_ID_FIELD, SKETCH_VERSION_FIELD] : []
}

/** 记录在指定观测日的正式清单里的归属日；歧义未核定时为空。 */
function formalDay(row: EntryRow): string {
  const verified = readDate(row[VERIFIED_DAY_FIELD])
  if (verified.valid && verified.days.length === 1) return verified.days[0]
  const observation = readDate(row['观测日期'])
  if (observation.valid && !observation.ambiguous) return observation.days[0]
  return ''
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const columns = [...meta.fields, ...extraColumns(key)]
  const header = ['id', ...columns, 'status']
  let rows = filterRows(hydrate(key, listRows(key)), filters)
  if (key === 'traverse_st' && String(filters['观测日期'] ?? '').trim()) {
    // 当天正式清单：歧义未核定的记录不进入任何一天的清单；
    // 查询能落到某一天时，只取归属该天的记录。
    const wanted = readDate(filters['观测日期'])
    const day = wanted.valid && wanted.days.length === 1 ? wanted.days[0] : ''
    rows = rows.filter((row) => {
      const formal = formalDay(row)
      return formal !== '' && (day === '' || formal === day)
    })
  }
  const lines = [header.map(csvCell).join(',')]
  for (const row of rows) {
    lines.push([row.id, ...columns.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `﻿${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}


export function getOverview() {
  const all = allRows()
  const cpoints = all['cpoint'] || []
  const levelings = all['leveling'] || []
  const adjustments = all['adjustment'] || []
  const datapacks = all['datapack'] || []
  return {
    totalControlPoints: cpoints.length,
    confirmedControlPoints: cpoints.filter(c => c.status === '已确认').length,
    pendingLevelings: levelings.filter(l => l.pending).length,
    completedAdjustments: adjustments.filter(a => a.status === '已确认').length,
    pendingDeliveries: datapacks.filter(d => d.pending).length,
  }
}
