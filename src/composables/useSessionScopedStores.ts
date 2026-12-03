import { watch } from 'vue'
import { useAuthStore } from '@/stores/modules/auth'
import { useGroupStore } from '@/stores/modules/group'
import { useGroupsStore } from '@/stores/modules/groups'
import { useMarketStore } from '@/stores/modules/market'
import { useMarketsStore } from '@/stores/modules/markets'
import { useMcpConnectionsStore } from '@/stores/modules/mcpConnections'
import { useMembersStore } from '@/stores/modules/members'
import { usePasskeysStore } from '@/stores/modules/passkeys'
import { useSettlementStore } from '@/stores/modules/settlement'

/**
 * Clears every store holding per-user or per-group data whenever the signed-in
 * user changes or signs out, so the next user of the tab never sees the
 * previous user's data. The first sign-in after boot leaves the stores alone.
 */
export default function useSessionScopedStores(): void {
  const auth = useAuthStore()
  const stores = [
    useGroupStore(),
    useGroupsStore(),
    useMarketsStore(),
    useMarketStore(),
    useMembersStore(),
    useSettlementStore(),
    useMcpConnectionsStore(),
    usePasskeysStore(),
  ]

  watch(
    () => auth.accountID,
    (_accountID, previousAccountID) => {
      if (previousAccountID === null) return
      for (const store of stores) store.reset()
    },
  )
}
