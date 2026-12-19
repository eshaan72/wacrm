import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'
import { requireRole } from '@/lib/auth/account'

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(),
  toErrorResponse: vi.fn(() => Response.json({ error: 'Request failed' }, { status: 500 })),
}))

const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const contact = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

function claimRequest() {
  return new Request('http://localhost/api/enquiries', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId: id, kind: 'claim' }),
  })
}

describe('enquiry claiming', () => {
  beforeEach(() => vi.clearAllMocks())

  it('guards a shared claim with account scope and compare-and-set on a null owner', async () => {
    let assigned: string | null = null
    const conditions = vi.fn()
    const notes = vi.fn(async () => ({ error: null }))
    const db = {
      from: (table: string) => {
        if (table === 'contact_notes') return { insert: notes }
        return {
          select() { return this },
          eq(...args: unknown[]) { conditions(...args); return this },
          neq(...args: unknown[]) { conditions(...args); return this },
          is(...args: unknown[]) { conditions(...args); return this },
          maybeSingle: async () => ({ data: { id: table === 'contacts' ? contact : id, contact_id: contact, status: 'open' }, error: null }),
          update({ assigned_agent_id }: { assigned_agent_id: string }) {
            return {
              eq(...args: unknown[]) { conditions(...args); return this },
              neq(...args: unknown[]) { conditions(...args); return this },
              is(...args: unknown[]) { conditions(...args); return this },
              select() { return this },
              async maybeSingle() {
                if (assigned) return { data: null, error: null }
                assigned = assigned_agent_id
                return { data: { assigned_agent_id }, error: null }
              },
            }
          },
        }
      },
    }
    const context = (userId: string) => ({
      userId, accountId: 'account-1', role: 'agent', supabase: db, account: { id: 'account-1', name: 'Test' },
    }) as unknown as Awaited<ReturnType<typeof requireRole>>
    vi.mocked(requireRole).mockResolvedValueOnce(context('agent-1')).mockResolvedValueOnce(context('agent-2'))

    const responses = await Promise.all([POST(claimRequest()), POST(claimRequest())])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    expect(requireRole).toHaveBeenCalledWith('agent')
    expect(conditions).toHaveBeenCalledWith('account_id', 'account-1')
    expect(conditions).toHaveBeenCalledWith('assigned_agent_id', null)
    expect(notes).toHaveBeenCalledTimes(1)
  })
})
