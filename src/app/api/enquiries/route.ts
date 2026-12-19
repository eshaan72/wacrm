import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { isAccountRole } from '@/lib/auth/roles'
import {
  businessDay, decodeWorkflowNote, dueFollowups, encodeWorkflowNote,
  FOLLOWUP_PREFIX, isWorkflowId, parseWorkflowAction, type FollowupRow, type WorkflowEntry,
} from '@/lib/inbox/enquiry-workflow'

type Note = { id: string; note_text: string; user_id: string; created_at: string }
const FOLLOWUP_SCAN_LIMIT = 1000
const MAX_DUE = 100

const jsonError = (error: string, status: number) => Response.json({ error }, { status })

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount()
    const url = new URL(request.url)
    const contactId = url.searchParams.get('contact')
    const day = businessDay()
    if (contactId !== null) {
      if (!isWorkflowId(contactId)) return jsonError('Invalid contact.', 400)
      const [noteResult, convoResult] = await Promise.all([
        ctx.supabase.from('contact_notes').select('id, note_text, user_id, created_at')
          .eq('account_id', ctx.accountId).eq('contact_id', contactId)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(80),
        ctx.supabase.from('conversations').select('id').eq('account_id', ctx.accountId)
          .eq('contact_id', contactId).order('last_message_at', { ascending: false }).limit(100),
      ])
      if (noteResult.error || convoResult.error) throw noteResult.error || convoResult.error
      const notes = (noteResult.data ?? []) as Note[]
      const ids = (convoResult.data ?? []).map((row) => row.id)
      const messageResult = ids.length ? await ctx.supabase.from('messages')
        .select('id, conversation_id, sender_type, sender_id, content_type, status, created_at')
        .in('conversation_id', ids).order('created_at', { ascending: false }).limit(80)
        : { data: [], error: null }
      if (messageResult.error) throw messageResult.error
      const messages = messageResult.data ?? []
      const actorIds = [...new Set([
        ...notes.map((row) => row.user_id),
        ...messages.flatMap((row) => row.sender_type === 'agent' && row.sender_id ? [row.sender_id] : []),
      ])]
      const profiles = actorIds.length
        ? await ctx.supabase.from('profiles').select('user_id, full_name, account_role')
          .eq('account_id', ctx.accountId).in('user_id', actorIds)
        : { data: [], error: null }
      if (profiles.error) throw profiles.error
      const people = new Map((profiles.data ?? []).map((p) => [p.user_id, p]))
      const profileRole = (id: string) => {
        const role = people.get(id)?.account_role
        return isAccountRole(role) ? role : null
      }
      const entries: WorkflowEntry[] = [
        ...notes.map((row): WorkflowEntry => {
          const item = decodeWorkflowNote(row.note_text)
          const base = { id: row.id, createdAt: row.created_at, actor: people.get(row.user_id)?.full_name || 'Team member' }
          return item ? { ...item, ...base } : {
            ...base, kind: 'note', detail: row.note_text, conversationId: '', dueOn: null,
            role: profileRole(row.user_id),
          }
        }),
        ...messages.map((row): WorkflowEntry => ({
          id: row.id, conversationId: row.conversation_id, createdAt: row.created_at,
          kind: row.sender_type === 'customer' ? 'incoming' : 'reply',
          actor: row.sender_type === 'customer' ? 'Customer'
            : row.sender_type === 'bot' ? 'Automation' : people.get(row.sender_id)?.full_name || 'Team member',
          role: row.sender_type === 'agent' && row.sender_id ? profileRole(row.sender_id) : null,
          detail: row.content_type + (row.sender_type === 'customer' ? '' : ' · ' + row.status),
          dueOn: null,
        })),
      ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 80)
      return Response.json({ entries, day, historyLimited: notes.length + messages.length >= 80 || ids.length === 100 })
    }

    const { data: notes, error } = await ctx.supabase.from('contact_notes')
      .select('note_text').eq('account_id', ctx.accountId)
      .like('note_text', FOLLOWUP_PREFIX + '%')
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .limit(FOLLOWUP_SCAN_LIMIT)
    if (error) throw error
    const due = dueFollowups((notes ?? []).map((row) => row.note_text), day)
    if (!due.length) return Response.json({ rows: [], day, limited: notes?.length === FOLLOWUP_SCAN_LIMIT })
    const ids = due.slice(0, MAX_DUE).map((row) => row.conversationId)
    const { data: conversations, error: conversationError } = await ctx.supabase.from('conversations')
      .select('id, status, assigned_agent_id, contact:contacts(name, phone)')
      .eq('account_id', ctx.accountId).in('id', ids).neq('status', 'closed')
    if (conversationError) throw conversationError
    const owners = [...new Set((conversations ?? []).flatMap((c) => c.assigned_agent_id ? [c.assigned_agent_id] : []))]
    const profiles = owners.length ? await ctx.supabase.from('profiles').select('user_id, full_name')
      .eq('account_id', ctx.accountId).in('user_id', owners) : { data: [], error: null }
    if (profiles.error) throw profiles.error
    const names = new Map((profiles.data ?? []).map((p) => [p.user_id, p.full_name]))
    const byId = new Map((conversations ?? []).map((c) => [c.id, c]))
    const rows: FollowupRow[] = due.flatMap(({ conversationId, dueOn, detail }) => {
      const conversation = byId.get(conversationId)
      if (!conversation) return []
      const contact = (Array.isArray(conversation.contact) ? conversation.contact[0] : conversation.contact) as
        { name?: string; phone?: string } | null | undefined
      return [{ conversationId, dueOn, detail, status: conversation.status,
        title: contact?.name || contact?.phone || 'Customer',
        owner: conversation.assigned_agent_id ? names.get(conversation.assigned_agent_id) || 'Assigned' : null }]
    })
    return Response.json({ rows, day, limited: notes?.length === FOLLOWUP_SCAN_LIMIT || due.length > MAX_DUE })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json') ||
        request.headers.get('sec-fetch-site') === 'cross-site') return jsonError('Invalid request.', 400)
    const ctx = await requireRole('agent')
    const raw = await request.json().catch(() => null)
    const action = parseWorkflowAction(raw)
    const id = raw?.conversationId
    if (!action || !isWorkflowId(id)) return jsonError('Check the enquiry details and try again.', 400)

    const { data: conversation, error } = await ctx.supabase.from('conversations')
      .select('id, contact_id, status, assigned_agent_id').eq('account_id', ctx.accountId)
      .eq('id', id).maybeSingle()
    if (error) throw error
    if (!conversation) return jsonError('Enquiry not found.', 404)
    const { data: contact, error: contactError } = await ctx.supabase.from('contacts')
      .select('id').eq('account_id', ctx.accountId).eq('id', conversation.contact_id).maybeSingle()
    if (contactError) throw contactError
    if (!contact) return jsonError('Customer not found.', 404)

    if ((action.kind === 'claim' || action.kind === 'followup') && conversation.status === 'closed') {
      return jsonError('Reopen this enquiry first.', 409)
    }

    if (action.kind === 'claim') {
      const { data: claimed, error: claimError } = await ctx.supabase.from('conversations')
        .update({ assigned_agent_id: ctx.userId }).eq('account_id', ctx.accountId)
        .eq('id', id).is('assigned_agent_id', null).neq('status', 'closed')
        .select('assigned_agent_id').maybeSingle()
      if (claimError) throw claimError
      if (claimed?.assigned_agent_id !== ctx.userId) {
        return jsonError('This enquiry is no longer available to claim. Refresh to see its owner.', 409)
      }
    }
    const { error: noteError } = await ctx.supabase.from('contact_notes').insert({
      contact_id: contact.id, account_id: ctx.accountId, user_id: ctx.userId,
      note_text: encodeWorkflowNote(action, id, ctx.role),
    })
    if (noteError) {
      if (action.kind === 'claim') {
        console.error('[enquiries] claim saved but history unavailable', noteError.code)
        return Response.json({ assignedAgentId: ctx.userId, warning: 'Claimed, but the timeline entry could not be saved.' })
      }
      throw noteError
    }
    return Response.json({ assignedAgentId: action.kind === 'claim' ? ctx.userId : undefined })
  } catch (error) {
    return toErrorResponse(error)
  }
}
