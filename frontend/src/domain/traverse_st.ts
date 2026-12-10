import type { EntryRow } from '@/data/types'

import { formatDays, readDate, verifiedDayOf, type DateReading } from './dates'

export const MODULE = 'traverse_st'
export const ENTITY = '导线测站'
export const NAME = '导线测站'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["测站编号", "仪器型号", "观测日期", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["测站编号", "仪器型号", "观测日期"]
export const STATUS_ORDER = ["草稿", "待确认", "待核", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

// 观测日期的记录附加字段：核对期间原填值保持原样，核定只增加依据字段。
export const OBSERVATION_FIELD = "观测日期"
export const VERIFIED_DAY_FIELD = "核定观测日"
export const SKETCH_FIELD = "采用草图"
export const SKETCH_ID_FIELD = "草图登记编号"
export const SKETCH_VERSION_FIELD = "草图版本"
export const PENDING_REVIEW_STATUS = "待核"

// 外业草图工作台里同号草图的确认状态是导线核对的依据。
export const SKETCH_SOURCE = 'sketchbook'
export const SKETCH_ID_SOURCE_FIELD = "登记编号"
export const SKETCH_DATE_SOURCE_FIELD = "绘制日期"
export const SKETCH_VERSION_SOURCE_FIELD = "生效版本"
export const SKETCH_CONFIRMED_STATUS = "已确认"

export type SketchCandidate = {
  sketchId: string
  version: string
  day: string
  status: string
}

function registrationOf(row: EntryRow): string {
  return String(row[SKETCH_ID_FIELD] || row['登记编号'] || '').trim()
}

/** 与导线测站同号、且绘制日期落在原填值可能日期内的草图。 */
export function matchingSketches(row: EntryRow, sketchRows: EntryRow[]): SketchCandidate[] {
  const registration = registrationOf(row)
  if (!registration) return []
  const observation = readDate(row[OBSERVATION_FIELD])
  if (!observation.valid) return []
  return sketchRows
    .filter((sketch) => String(sketch[SKETCH_ID_SOURCE_FIELD] ?? '').trim() === registration)
    .map((sketch) => ({
      sketchId: registration,
      version: String(sketch[SKETCH_VERSION_SOURCE_FIELD] ?? '').trim(),
      status: String(sketch.status ?? ''),
      day: verifiedDayOf(sketch[SKETCH_DATE_SOURCE_FIELD]),
    }))
    .filter((item) => item.day !== '' && observation.days.includes(item.day))
}

/** 原填值可能对应的观测日；歧义只有原值本身造成的，草图不额外扩出日期。 */
export function candidateDays(row: EntryRow): string[] {
  return readDate(row[OBSERVATION_FIELD]).days
}

/** 记录是否仍需值班员核对日期：原填值有月日歧义且尚未核定。 */
export function needsReview(row: EntryRow): boolean {
  if (verifiedDayOf(row[VERIFIED_DAY_FIELD])) return false
  return readDate(row[OBSERVATION_FIELD]).ambiguous
}

/** 同一版本、同一日期、同一状态的草图只算一份依据（历史库里可能有重复登记）。 */
export function distinctSketches(sketches: SketchCandidate[]): SketchCandidate[] {
  const seen = new Set<string>()
  return sketches.filter((item) => {
    const key = `${item.version}|${item.day}|${item.status}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 唯一已确认的同号草图只支持一个日期、且与原单可能的日期一致时，可直接采用它。 */
export function soleConfirmedSketch(
  sketches: SketchCandidate[],
  observation?: DateReading,
): SketchCandidate | undefined {
  if (!observation) return undefined
  const confirmed = distinctSketches(sketches.filter((item) => item.status === SKETCH_CONFIRMED_STATUS))
  if (confirmed.length !== 1) return undefined
  const only = confirmed[0]
  return observation.days.includes(only.day) ? only : undefined
}

export function reviewMessage(row: EntryRow, sketches: SketchCandidate[]): string {
  const registration = registrationOf(row) || '同号'
  const confirmed = distinctSketches(sketches.filter((item) => item.status === SKETCH_CONFIRMED_STATUS))
  const days = candidateDays(row)
  if (new Set(confirmed.map((item) => item.day)).size > 1) {
    const versions = confirmed.map((item) => `${item.version || '未标版本'}（${item.day}）`).join('、')
    return `登记编号 ${registration} 的草图 ${versions} 均已确认但支持不同观测日，请先明确所依据的草图版本和日期`
  }
  return `登记编号 ${registration} 的原填观测日期「${String(row[OBSERVATION_FIELD] ?? '')}」存在月日歧义（${formatDays(days)}），请先核对并明确观测日`
}

export type ConfirmationCheck = {
  ok: boolean
  message: string
  /** 可直接落定的观测日；需要值班员核定时为空。 */
  day?: string
  sketchId?: string
  sketchVersion?: string
}

/**
 * 确认记录前的日期依据检查：
 * 1. 原填日期明确的原单照常确认，同号草图若只支持该日期，顺带记下依据；
 * 2. 原填日期有月日歧义、同号草图里只有一个已确认版本支持其中一天时，直接采用它；
 * 3. 值班员明确核定的日期与版本必须和同号草图对得上；
 * 4. 其余依据不唯一的情况要求值班员先核定。
 */
export function checkConfirmation(
  row: EntryRow,
  sketches: SketchCandidate[],
  explicitDay?: string,
  explicitVersion?: string,
): ConfirmationCheck {
  const registration = registrationOf(row)
  const verified = verifiedDayOf(row[VERIFIED_DAY_FIELD])
  if (verified) {
    return {
      ok: true,
      message: '',
      day: verified,
      sketchId: String(row[SKETCH_ID_FIELD] ?? ''),
      sketchVersion: String(row[SKETCH_VERSION_FIELD] ?? ''),
    }
  }
  const observation: DateReading = readDate(row[OBSERVATION_FIELD])
  if (!observation.valid) {
    return {
      ok: false,
      message: `原填观测日期「${String(row[OBSERVATION_FIELD] ?? '')}」不是有效日期，请先核对后再确认记录`,
    }
  }
  const candidates = observation.days
  const distinctConfirmed = distinctSketches(
    sketches.filter((item) => item.status === SKETCH_CONFIRMED_STATUS),
  )

  if (explicitDay) {
    if (!candidates.includes(explicitDay)) {
      return {
        ok: false,
        message: `观测日 ${explicitDay} 不是「${String(row[OBSERVATION_FIELD] ?? '')}」可能对应的日期（${formatDays(candidates)}）`,
      }
    }
    if (explicitVersion) {
      const chosen = sketches.find((item) => item.version === explicitVersion)
      if (!chosen) {
        return { ok: false, message: `没有找到版本 ${explicitVersion} 的同号草图` }
      }
      if (chosen.status !== SKETCH_CONFIRMED_STATUS) {
        return { ok: false, message: `版本 ${explicitVersion} 的同号草图尚未确认，不能作为办结依据` }
      }
      if (chosen.day !== explicitDay) {
        return {
          ok: false,
          message: `版本 ${explicitVersion} 的草图绘制日期是 ${chosen.day}，与所选观测日 ${explicitDay} 不一致`,
        }
      }
      return { ok: true, message: '', day: chosen.day, sketchId: chosen.sketchId, sketchVersion: chosen.version }
    }
    // 两张同号原件分别支持不同日期时，只选日期不够，必须点名所依据的版本。
    const confirmedDays = new Set(distinctConfirmed.map((item) => item.day))
    if (confirmedDays.size > 1) {
      return {
        ok: false,
        message: `登记编号 ${registration} 有多张已确认的同号草图分别支持不同观测日（${formatDays(
          [...confirmedDays].sort(),
        )}），请先明确所依据的草图版本和日期`,
      }
    }
    const onDay = distinctConfirmed.filter((item) => item.day === explicitDay)
    if (onDay.length > 1) {
      return {
        ok: false,
        message: `登记编号 ${registration} 在观测日 ${explicitDay} 有多张已确认的同号草图（${onDay
          .map((item) => item.version || '未标版本')
          .join('、')}），请先明确所依据的草图版本`,
      }
    }
    return {
      ok: true,
      message: '',
      day: explicitDay,
      sketchId: registration,
      sketchVersion: onDay[0]?.version ?? '',
    }
  }

  // 原填日期明确：照常确认；同号草图里唯一支持该日的已确认版本顺带作为依据。
  if (!observation.ambiguous) {
    const day = observation.days[0]
    const onDay = distinctConfirmed.filter((item) => item.day === day)
    if (onDay.length > 1) {
      return { ok: false, message: reviewMessage(row, sketches) }
    }
    return {
      ok: true,
      message: '',
      day,
      sketchId: onDay.length ? registration : '',
      sketchVersion: onDay[0]?.version ?? '',
    }
  }

  // 原填日期有月日歧义：唯一已确认的同号草图直接作为办结依据。
  const soleConfirmed = soleConfirmedSketch(sketches, observation)
  if (soleConfirmed) {
    return {
      ok: true,
      message: '',
      day: soleConfirmed.day,
      sketchId: soleConfirmed.sketchId,
      sketchVersion: soleConfirmed.version,
    }
  }

  return { ok: false, message: reviewMessage(row, sketches) }
}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const observation = readDate(values[OBSERVATION_FIELD])
  if (!observation.valid && values[OBSERVATION_FIELD]?.trim()) {
    missing.push(`${OBSERVATION_FIELD}（${values[OBSERVATION_FIELD]} 不是有效日期）`)
  }
  return missing
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
