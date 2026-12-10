<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th v-if="isTraverse" data-testid="column-verified">核定观测日</th>
          <th v-if="isTraverse">采用草图</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="String(row.id)"
          :data-testid="`row-${row.id}`"
          :data-status="String(row.__status ?? row.status)"
          :data-review="row.__review ? 'yes' : 'no'"
          :data-days="String(row._days ?? '')"
          :data-verified-day="String(row.核定观测日 ?? '')"
          :data-sketch="String(row.采用草图 ?? '')"
        >
          <td v-for="column in meta.fields" :key="column">{{ cellText(row, column) }}</td>
          <td v-if="isTraverse" data-testid="verified-day">{{ verifiedDayText(row) }}</td>
          <td v-if="isTraverse" data-testid="sketch-basis">{{ row.采用草图 || '—' }}</td>
          <td data-testid="row-status">{{ displayStatus(row) }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
            <button
              v-if="isTraverse && row.__review"
              class="link"
              type="button"
              :data-testid="`review-${row.id}`"
              @click="openReview(row)"
            >
              核定观测日
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + (isTraverse ? 4 : 2)" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="reviewRow" class="modal-backdrop" data-testid="review-modal">
      <form class="modal" @submit.prevent="submitReview">
        <h3>核定观测日</h3>
        <p class="page-desc" data-testid="review-message">{{ reviewMessage }}</p>
        <p class="page-desc">
          原填观测日期：{{ reviewRow.观测日期 }}
          <span v-if="reviewReading">（可读作 {{ reviewReading }}）</span>
        </p>
        <label class="create-field">
          <span>所依据的观测日</span>
          <select v-model="reviewDay" data-testid="review-day">
            <option v-for="day in reviewDays" :key="day" :value="day">{{ day }}</option>
          </select>
        </label>
        <label v-if="reviewSketches.length" class="create-field">
          <span>所依据的草图版本</span>
          <select v-model="reviewVersion" data-testid="review-version">
            <option value="">不指定草图版本</option>
            <option v-for="sketch in reviewSketches" :key="sketch.version || sketch.day" :value="sketch.version">
              {{ sketch.version || '未标版本' }} · {{ sketch.day }} · {{ sketch.status }}
            </option>
          </select>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="cancelReview">取消</button>
          <button class="btn primary" data-testid="submit-review" type="submit">按核定日期确认记录</button>
        </div>
      </form>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  confirmationPlan,
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  type ActionOptions,
  type ConfirmationPlan,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import type { SketchCandidate } from '@/domain/traverse_st'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const isTraverse = meta.key === 'traverse_st'
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const reviewRow = ref<EntryRow | null>(null)
const reviewMessage = ref('')
const reviewDays = ref<string[]>([])
const reviewSketches = ref<SketchCandidate[]>([])
const reviewDay = ref('')
const reviewVersion = ref('')
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => displayStatus(row) === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => displayStatus(row) === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => displayStatus(row) === status).length,
  })),
)
const reviewReading = computed(() => reviewDays.value.join(' 或 '))

function displayStatus(row: EntryRow): string {
  return String(row.__status ?? row.status)
}

function cellText(row: EntryRow, column: string): string {
  // 观测日期一列始终显示原填值；可能的两个日期放在「核定观测日」一列提示。
  return String(row[column] ?? '—')
}

function verifiedDayText(row: EntryRow): string {
  if (row['核定观测日']) return String(row['核定观测日'])
  if (!row.__review) return '—'
  const days = String(row._days ?? '').split(' ').filter(Boolean)
  return days.length > 1 ? `待核（${days.join(' 或 ')}）` : '待核'
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

function cancelReview() {
  reviewRow.value = null
  reviewDay.value = ''
  reviewVersion.value = ''
}

async function submitReview() {
  if (!reviewRow.value) return
  await commitAction('确认记录', reviewRow.value, {
    day: reviewDay.value,
    version: reviewVersion.value || undefined,
  })
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  if (isTraverse && action === '确认记录') {
    // 依据检查只读本地数据，不含渲染开销；有月日歧义时先弹核定窗口。
    const plan = confirmationPlan(meta.key, Number(row.id))
    if (plan.kind === 'error') {
      errorMessage.value = plan.message
      return
    }
    if (plan.kind === 'choose') {
      showReview(row, plan)
      return
    }
  }
  await commitAction(action, row)
}

function showReview(row: EntryRow, plan: ConfirmationPlan) {
  reviewRow.value = row
  reviewMessage.value = plan.message
  reviewDays.value = plan.days.length ? plan.days : String(row._days ?? '').split(' ').filter(Boolean)
  reviewSketches.value = plan.sketches
  reviewDay.value = reviewDays.value[0] ?? ''
  // 有多个已确认版本时故意不预选，要求值班员点名所依据的版本。
  const confirmedDays = new Set(plan.sketches.filter((item) => item.status === '已确认').map((item) => item.day))
  reviewVersion.value = plan.sketches.length === 1 || confirmedDays.size <= 1 ? (plan.sketches[0]?.version ?? '') : ''
  // 展示用：原单的已确认草图一并列出，值班员可核对版本与日期是否对得上。
  if (!plan.sketches.length) {
    reviewSketches.value = []
  }
}

function openReview(row: EntryRow) {
  errorMessage.value = ''
  const plan = confirmationPlan(meta.key, Number(row.id))
  if (plan.kind === 'error') {
    errorMessage.value = plan.message
    return
  }
  if (plan.kind === 'choose') {
    showReview(row, plan)
    return
  }
  // 已经能推导出唯一依据：核定窗口也允许值班员直接按建议办结。
  showReview(row, {
    ...plan,
    days: String(row._days ?? '').split(' ').filter(Boolean),
    message: '当前原单已有唯一可依据的草图与日期，可直接执行确认记录。',
  })
}

async function commitAction(action: string, row: EntryRow, options: ActionOptions = {}) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action, options)
    if (!result.ok) throw new Error(result.message)
    reviewRow.value = null
    reviewDay.value = ''
    reviewVersion.value = ''
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
