// 日期原值的读取规则：历史台账里的观测日期可能写成 2026-03-04、03/04/2026，
// 也可能写成 2026-04-030 这类无效值。斜杠写法在月、日都不超过 12 时天然有
// 月日歧义，两个可能的日期都要保留，不能凭猜测只取其中一个。

export type DateReading = {
  raw: string
  /** 至少能解析出一个合法日期。 */
  valid: boolean
  /** 可能的日期（YYYY-MM-DD，升序）。有月日歧义时是两个。 */
  days: string[]
  /** 月日歧义：原值可以读成两个不同的合法日期。 */
  ambiguous: boolean
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function makeDay(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

function uniqueDays(days: (string | null)[]): string[] {
  return [...new Set(days.filter((day): day is string => day !== null))].sort()
}

/** 读取一个日期原值；无法识别或不存在于日历上的值视为无效。 */
export function readDate(raw: unknown): DateReading {
  const text = String(raw ?? '').trim()
  if (!text) {
    return { raw: text, valid: false, days: [], ambiguous: false }
  }

  // 年在前：2026-03-04、2026/3/4、2026.3.4、2026年3月4日。
  let match = /^(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})$/.exec(text)
  const chinese = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?$/.exec(text)
  if (match || chinese) {
    const parts = match ?? chinese!
    const day = makeDay(Number(parts[1]), Number(parts[2]), Number(parts[3]))
    const days = uniqueDays([day])
    return { raw: text, valid: days.length > 0, days, ambiguous: false }
  }

  // 年在后：03/04/2026。月、日都可能在前，两种解释都成立时保留两个日期。
  match = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})$/.exec(text)
  if (match) {
    const year = Number(match[3])
    const first = Number(match[1])
    const second = Number(match[2])
    const days = uniqueDays([
      makeDay(year, first, second),
      makeDay(year, second, first),
    ])
    return { raw: text, valid: days.length > 0, days, ambiguous: days.length > 1 }
  }

  return { raw: text, valid: false, days: [], ambiguous: false }
}

/** 记录上已经核定的日期；没有或无效时返回空串。 */
export function verifiedDayOf(raw: unknown): string {
  const reading = readDate(raw)
  return reading.valid && reading.days.length === 1 ? reading.days[0] : ''
}

export function formatDays(days: string[]): string {
  return days.join(' 或 ')
}
