import { beforeEach, describe, expect, it } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import useSessionScopedStores from '@/composables/useSessionScopedStores'
import { useAuthStore } from '@/stores/modules/auth'
import { useMarketsStore } from '@/stores/modules/markets'
import { jwtFor } from '@/__tests__/util'

describe('useSessionScopedStores', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function setUp() {
    const auth = useAuthStore()
    auth.$patch({ JWT: jwtFor('a@example.com', 1) })
    effectScope().run(useSessionScopedStores)
    const markets = useMarketsStore()
    markets.$patch({ markets: [] })
    return { auth, markets }
  }

  it('clears group data when the user logs out', async () => {
    const { auth, markets } = setUp()
    auth.reset()
    await nextTick()
    expect(markets.markets).toBeNull()
  })

  it('clears group data when a different user takes over', async () => {
    const { auth, markets } = setUp()
    auth.$patch({ JWT: jwtFor('b@example.com', 2) })
    await nextTick()
    expect(markets.markets).toBeNull()
  })

  it('keeps group data when the same account gets a new token, even with a changed email', async () => {
    const { auth, markets } = setUp()
    auth.$patch({ JWT: jwtFor('a.new@example.com', 1) })
    await nextTick()
    expect(markets.markets).toEqual([])
  })
})
