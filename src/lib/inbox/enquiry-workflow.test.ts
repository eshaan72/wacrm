import { describe, expect, it } from 'vitest'
import { businessDay, decodeWorkflowNote, dueFollowups, encodeWorkflowNote, parseWorkflowAction } from './enquiry-workflow'

const a = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const b = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const c = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const schedule = (id: string, dueOn: string) =>
  encodeWorkflowNote({ kind: 'followup', detail: 'Check stock', dueOn }, id, 'agent')

describe('team enquiry workflows', () => {
  it('uses the Hyderabad calendar date at midnight', () => {
    expect(businessDay(new Date('2026-12-18T18:29:59Z'))).toBe('2026-12-18')
    expect(businessDay(new Date('2026-12-18T18:30:00Z'))).toBe('2026-12-19')
  })

  it('rejects invalid due dates and missing activity details', () => {
    expect(parseWorkflowAction({ kind: 'followup', dueOn: '2026-02-31' })).toBeNull()
    expect(parseWorkflowAction({ kind: 'payment', detail: ' ' })).toBeNull()
    expect(parseWorkflowAction({ kind: 'payment', detail: ' Paid, invoice 101 ' }))
      .toEqual({ kind: 'payment', detail: 'Paid, invoice 101', dueOn: null })
  })

  it('handles reschedules and completions before selecting due activities', () => {
    const notes = [
      schedule(a, '2026-12-22'),
      encodeWorkflowNote({ kind: 'done', detail: '', dueOn: null }, b, 'admin'),
      schedule(c, '2026-12-18'),
      schedule(a, '2026-12-19'), schedule(b, '2026-12-19'),
    ]
    expect(dueFollowups(notes, '2026-12-19').map((entry) => entry.conversationId)).toEqual([c])
  })

  it('distinguishes ordinary notes from typed workflow activity', () => {
    expect(decodeWorkflowNote('Customer asked about a bag')).toBeNull()
    expect(decodeWorkflowNote('FBWF1:malformed')).toBeNull()
    expect(decodeWorkflowNote(schedule(a, '2026-12-19'))).toMatchObject({ role: 'agent', conversationId: a })
  })
})
