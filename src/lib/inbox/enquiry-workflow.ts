import { isAccountRole, type AccountRole } from '@/lib/auth/roles'

export const ENQUIRY_PREFIX = 'FBWF1:'
export const FOLLOWUP_PREFIX = 'FBWF1:followup:'
export const WORKFLOW_KINDS = ['claim', 'product', 'stock', 'payment', 'followup', 'done'] as const
export type WorkflowKind = typeof WORKFLOW_KINDS[number]
export type WorkflowAction = { kind: WorkflowKind; detail: string; dueOn: string | null }
export type WorkflowEntry = Omit<WorkflowAction, "kind"> & {
  kind: WorkflowKind | "note" | "reply" | "incoming"
  id: string
  conversationId: string
  actor: string
  role: AccountRole | null
  createdAt: string
}
export type FollowupRow = {
  conversationId: string
  title: string
  status: string
  owner: string | null
  dueOn: string
  detail: string
}

export function isWorkflowId(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
}

export function businessDay(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const field = (name: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === name)?.value
  return `${field('year')}-${field('month')}-${field('day')}`
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function parseWorkflowAction(value: unknown): WorkflowAction | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const kind = WORKFLOW_KINDS.find((kind) => raw.kind === kind)
  if (!kind || (raw.detail != null && typeof raw.detail !== 'string')) return null
  const detail = typeof raw.detail === 'string' ? raw.detail.trim() : ''
  if (detail.length > 500) return null
  if (kind === 'followup') {
    return validDate(raw.dueOn) ? { kind, detail, dueOn: raw.dueOn } : null
  }
  if (['product', 'stock', 'payment'].includes(kind) && !detail) return null
  return { kind, detail: kind === 'claim' || kind === 'done' ? '' : detail, dueOn: null }
}

export function encodeWorkflowNote(
  action: WorkflowAction, conversationId: string, role: AccountRole,
): string {
  const prefix = action.kind === 'followup' || action.kind === 'done' ? FOLLOWUP_PREFIX : ENQUIRY_PREFIX
  return prefix + JSON.stringify({ ...action, conversationId, role })
}

export function decodeWorkflowNote(
  note: string,
): (WorkflowAction & { conversationId: string; role: AccountRole }) | null {
  const prefix = note.startsWith(FOLLOWUP_PREFIX) ? FOLLOWUP_PREFIX : ENQUIRY_PREFIX
  if (!note.startsWith(prefix) || note.length > 4_000) return null
  try {
    const raw = JSON.parse(note.slice(prefix.length))
    const action = parseWorkflowAction(raw)
    if (!action || !isWorkflowId(raw.conversationId) || !isAccountRole(raw.role)) return null
    if ((action.kind === 'followup' || action.kind === 'done') !== (prefix === FOLLOWUP_PREFIX)) return null
    return { ...action, conversationId: raw.conversationId, role: raw.role }
  } catch {
    return null
  }
}

export function dueFollowups(notes: readonly string[], day: string) {
  const seen = new Set<string>()
  return notes.flatMap((note) => {
    const entry = decodeWorkflowNote(note)
    if (!entry || !['followup', 'done'].includes(entry.kind) || seen.has(entry.conversationId)) return []
    seen.add(entry.conversationId)
    return entry.dueOn && entry.dueOn <= day ? [{ ...entry, dueOn: entry.dueOn }] : []
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn))
}
