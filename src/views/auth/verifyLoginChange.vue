<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { errorToString, notifySentry } from '@/utils/errors'
import { useAccountStore } from '@/stores/modules/account'
import AuthCard from '@/components/authCard.vue'

const { t } = useI18n()
const route = useRoute()
const accountStore = useAccountStore()

type State = 'ready' | 'confirming' | 'success' | 'failure'

const state = ref<State>('ready')
const errorText = ref<string | null>(null)

// Backend emails link with `?key=`, but the route also accepts the key as a path segment.
function verifyLoginChangeKey(): string {
  const param = route.params.key
  if (typeof param === 'string' && param) return param
  if (Array.isArray(route.query.key)) return route.query.key[0] ?? ''
  return route.query.key ?? ''
}

// Confirming waits for a click: mail scanners open emailed links and run their scripts.
async function confirm(): Promise<void> {
  state.value = 'confirming'
  try {
    const result = await accountStore.verifyLoginChange(verifyLoginChangeKey())
    if (result.ok) {
      state.value = 'success'
    } else {
      state.value = 'failure'
      errorText.value = Object.values(result.val).flat().join(', ')
    }
  } catch (err) {
    notifySentry(err)
    state.value = 'failure'
    errorText.value = errorToString(err)
  }
}
</script>

<template>
  <main id="main-content" class="auth-view">
    <auth-card>
      <h1>{{ t('auth.verifyLoginChange.title') }}</h1>

      <template v-if="state === 'ready' || state === 'confirming'">
        <p>{{ t('auth.verifyLoginChange.description') }}</p>
        <div class="actions">
          <Button
            :label="t('auth.verifyLoginChange.button')"
            :disabled="state === 'confirming'"
            data-testid="verify-login-change-confirm"
            @click="confirm"
          />
        </div>
      </template>

      <Message
        v-else-if="state === 'success'"
        severity="success"
        class="inline-message"
        data-testid="verify-login-change-success"
      >
        {{ t('auth.verifyLoginChange.success') }}
      </Message>

      <Message
        v-else
        severity="error"
        class="inline-message"
        data-testid="verify-login-change-failure"
      >
        {{ t('auth.verifyLoginChange.failure', { error: errorText }) }}
      </Message>
    </auth-card>
  </main>
</template>
