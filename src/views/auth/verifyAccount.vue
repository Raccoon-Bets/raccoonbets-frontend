<script setup lang="ts">
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Err, Ok } from 'ts-results'
import Button from 'primevue/button'
import Message from 'primevue/message'
import config from '@/config'
import FormField from '@/components/formField.vue'
import useFormErrorHandling from '@/composables/useFormErrorHandling'
import { afterAuthRoute } from '@/utils/returnTo'
import { useAccountStore } from '@/stores/modules/account'
import AuthCard from '@/components/authCard.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const accountStore = useAccountStore()

// Backend emails link with `?key=`, but the route also accepts the key as a path segment.
function verifyAccountKey(): string {
  const param = route.params.key
  if (typeof param === 'string' && param) return param
  if (Array.isArray(route.query.key)) return route.query.key[0] ?? ''
  return route.query.key ?? ''
}

const form = reactive({
  password: '',
  confirmation: '',
})
const URL = `${config.APIURL}/verify-account`
const { submitHandler, errors, error, isProcessing } = useFormErrorHandling(
  async () => {
    if (form.password !== form.confirmation) {
      return new Err({
        password_confirmation: [t('auth.verifyAccount.mismatch')],
      })
    }
    return accountStore
      .verifyAccount(verifyAccountKey(), form.password)
      .then((r) => (r.ok ? Ok.EMPTY : r))
  },
  async () => {
    await router.push(afterAuthRoute())
  },
)
</script>

<template>
  <main id="main-content" class="auth-view">
    <auth-card>
      <h1>{{ t('auth.verifyAccount.title') }}</h1>
      <p>{{ t('auth.verifyAccount.description') }}</p>

      <form method="post" :action="URL" @submit.prevent="submitHandler">
        <form-field
          v-model="form.password"
          type="password"
          object="user"
          field="password"
          :label="t('user.password')"
          :errors="errors"
          required
          autocomplete="new-password"
          data-testid="verify-account-password"
        />

        <form-field
          v-model="form.confirmation"
          type="password"
          object="user"
          field="password_confirmation"
          :label="t('user.passwordConfirmation')"
          :errors="errors"
          required
          autocomplete="new-password"
          data-testid="verify-account-password-confirmation"
        />

        <div class="actions">
          <Button
            type="submit"
            :label="t('auth.verifyAccount.button')"
            :disabled="isProcessing"
            data-testid="verify-account-submit"
          />
        </div>
      </form>

      <Message
        v-if="error"
        severity="error"
        class="inline-message"
        data-testid="verify-account-error"
      >
        {{ error }}
      </Message>
    </auth-card>
  </main>
</template>
