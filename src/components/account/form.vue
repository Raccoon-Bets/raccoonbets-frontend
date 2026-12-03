<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Ok } from 'ts-results'
import { useI18n } from 'vue-i18n'
import Button from 'primevue/button'
import Message from 'primevue/message'
import config from '@/config'
import FormField from '@/components/formField.vue'
import useFormErrorHandling from '@/composables/useFormErrorHandling'
import type { UserJSONUp } from '@/stores/coding'
import { useAccountStore } from '@/stores/modules/account'
import { global } from '@/i18n'
import type { SupportedLocale } from '@/i18n/locales'

const { t } = useI18n()
const accountStore = useAccountStore()

const URL = `${config.APIURL}/account`
const email = ref(accountStore.currentUser?.email ?? '')
const currentPassword = ref('')
const pendingEmail = ref<string | null>(null)
const user: UserJSONUp = reactive({
  name: accountStore.currentUser?.name ?? '',
  locale: accountStore.currentUser?.locale ?? (global.locale.value as SupportedLocale),
  venmo_handle: accountStore.currentUser?.venmoHandle ?? null,
  paypal_handle: accountStore.currentUser?.paypalHandle ?? null,
  cashapp_cashtag: accountStore.currentUser?.cashappCashtag ?? null,
})

// v-model needs strings; empty submits as null so the backend clears the handle.
// Handles are stored bare, so strip a pasted sigil before it reaches the model.
function handleModel(field: 'venmo_handle' | 'paypal_handle' | 'cashapp_cashtag', prefix: string) {
  return computed({
    get: () => user[field] ?? '',
    set: (value: string) => {
      let handle = value.trim()
      if (handle.startsWith(prefix)) handle = handle.slice(prefix.length).trim()
      user[field] = handle === '' ? null : handle
    },
  })
}
const venmoHandle = handleModel('venmo_handle', '@')
const paypalHandle = handleModel('paypal_handle', 'paypal.me/')
const cashappCashtag = handleModel('cashapp_cashtag', '$')

const emailChanged = computed<boolean>(() => {
  const current = accountStore.currentUser?.email ?? ''
  return email.value.trim() !== current
})
const needsPassword = computed<boolean>(
  () => emailChanged.value && (accountStore.currentUser?.hasPassword ?? false),
)
const profileChanged = computed<boolean>(() => {
  const current = accountStore.currentUser
  if (current === null) return true
  return (
    user.name !== current.name ||
    user.venmo_handle !== current.venmoHandle ||
    user.paypal_handle !== current.paypalHandle ||
    user.cashapp_cashtag !== current.cashappCashtag
  )
})
const dirty = computed<boolean>(() => emailChanged.value || profileChanged.value)

// The new address only takes effect once its owner confirms the emailed link,
// so the field goes back to the current address after the request is sent.
async function requestEmailChange() {
  const requested = email.value.trim()
  const result = await accountStore.changeEmail({
    email: requested,
    password: needsPassword.value ? currentPassword.value : undefined,
  })
  if (result.ok) {
    pendingEmail.value = requested
    email.value = accountStore.currentUser?.email ?? ''
    currentPassword.value = ''
  }
  return result
}

const success = ref(false)
const { submitHandler, errors, error, isProcessing } = useFormErrorHandling(
  async () => {
    success.value = false
    pendingEmail.value = null
    if (emailChanged.value) {
      const change = await requestEmailChange()
      if (!change.ok) return change
    }
    return profileChanged.value ? accountStore.updateAccount({ ...user }) : Ok.EMPTY
  },
  () => {
    success.value = true
  },
  () => {
    success.value = false
  },
)

watch(
  () => accountStore.currentUser,
  (current) => {
    if (current === null) return // requireAuth will handle redirect
    email.value = current.email ?? ''
    user.name = current.name
    if (current.locale) user.locale = current.locale
    user.venmo_handle = current.venmoHandle
    user.paypal_handle = current.paypalHandle
    user.cashapp_cashtag = current.cashappCashtag
  },
)
</script>

<template>
  <p v-if="!accountStore.currentUser">
    {{ t('messages.loading') }}
  </p>

  <form
    v-else
    method="patch"
    :action="URL"
    data-testid="account-form"
    @submit.prevent="submitHandler"
  >
    <h2>{{ t('account.profile.title') }}</h2>

    <form-field
      v-model="user.name"
      type="text"
      object="user"
      field="name"
      required
      :errors="errors"
      :label="t('user.name')"
      autocomplete="name"
      data-testid="account-name"
    />

    <form-field
      v-model="email"
      type="email"
      object="user"
      field="email"
      required
      :errors="errors"
      :label="t('user.email')"
      autocomplete="email"
      data-testid="account-email"
    />

    <form-field
      v-if="needsPassword"
      v-model="currentPassword"
      type="password"
      object="user"
      field="password"
      required
      :errors="errors"
      :label="t('account.email.passwordLabel')"
      autocomplete="current-password"
      data-testid="account-email-password"
    />
    <p v-if="needsPassword">{{ t('account.email.passwordHint') }}</p>

    <h2>{{ t('account.paymentHandles.title') }}</h2>
    <p>{{ t('account.paymentHandles.description') }}</p>

    <form-field
      v-model="venmoHandle"
      type="text"
      object="user"
      field="venmo_handle"
      prefix="@"
      :errors="errors"
      :label="t('account.paymentHandles.venmo')"
      :placeholder="t('account.paymentHandles.venmoPlaceholder')"
      maxlength="30"
      autocomplete="off"
      data-testid="account-venmo"
    />

    <form-field
      v-model="paypalHandle"
      type="text"
      object="user"
      field="paypal_handle"
      prefix="paypal.me/"
      :errors="errors"
      :label="t('account.paymentHandles.paypal')"
      :placeholder="t('account.paymentHandles.paypalPlaceholder')"
      maxlength="20"
      autocomplete="off"
      data-testid="account-paypal"
    />

    <form-field
      v-model="cashappCashtag"
      type="text"
      object="user"
      field="cashapp_cashtag"
      prefix="$"
      :errors="errors"
      :label="t('account.paymentHandles.cashapp')"
      :placeholder="t('account.paymentHandles.cashappPlaceholder')"
      maxlength="20"
      autocomplete="off"
      data-testid="account-cashapp"
    />

    <div class="actions">
      <Button
        type="submit"
        :label="t('account.button')"
        :disabled="!dirty || isProcessing"
        data-testid="account-submit"
      />
    </div>
  </form>

  <Message v-if="error" severity="error" class="inline-message" data-testid="account-errors">
    {{ error }}
  </Message>
  <Message v-if="success" severity="success" class="inline-message" data-testid="account-success">
    {{ t('account.success') }}
  </Message>
  <Message
    v-if="pendingEmail"
    severity="info"
    class="inline-message"
    data-testid="account-email-pending"
  >
    {{ t('account.email.checkInbox', { email: pendingEmail }) }}
  </Message>
</template>
