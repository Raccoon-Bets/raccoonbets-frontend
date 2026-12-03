import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSettlementStore } from '@/stores/modules/settlement'

vi.mock('@/config/tenant', () => ({ groupSlug: 'trash-pandas', isApex: false }))

const settleUpBody = (amountCents: number) => ({
  currency: 'USD',
  note: `Owes ${String(amountCents)}`,
  transfers: [
    {
      payer_membership_id: 1,
      payee_membership_id: 2,
      amount_cents: amountCents,
      payee: { membership_id: 2, name: 'Sancho' },
    },
  ],
})

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

describe('settlement store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps the newest settle-up snapshot when an older response arrives last', async () => {
    const resolvers: ((response: Response) => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => resolvers.push(resolve))),
    )

    const settlement = useSettlementStore()
    const older = settlement.loadSettleUp()
    const newer = settlement.loadSettleUp()
    resolvers[1](jsonResponse(settleUpBody(2000)))
    await newer
    resolvers[0](jsonResponse(settleUpBody(1000)))
    await older

    expect(settlement.transfers?.[0].amountCents).toBe(2000)
    expect(settlement.settleUpNote).toBe('Owes 2000')
    expect(settlement.transfersLoading).toBe(false)
  })
})
