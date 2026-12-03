import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { Ok } from 'ts-results'
import PrimeVue from 'primevue/config'
import AccountForm from '@/components/account/form.vue'
import { useAccountStore } from '@/stores/modules/account'
import i18n from '@/i18n'
import type { User } from '@/types'

function buildUser(overrides: Partial<User> = {}): User {
  return {
    email: 'rocky@example.com',
    name: 'Rocky',
    hasPassword: true,
    locale: 'en',
    venmoHandle: null,
    paypalHandle: null,
    cashappCashtag: null,
    passkeys: [],
    notificationPreferences: {},
    vapidPublicKey: null,
    pushPromptDismissedAt: null,
    ...overrides,
  }
}

function mountForm(user: User) {
  const pinia = createTestingPinia({ createSpy: vi.fn })
  const account = useAccountStore(pinia)
  account.currentUser = user
  vi.mocked(account.changeEmail).mockResolvedValue(Ok.EMPTY)
  const wrapper = mount(AccountForm, { global: { plugins: [pinia, i18n, PrimeVue] } })
  return { wrapper, account }
}

describe('AccountForm email change', () => {
  it('asks for the password only once the email is edited, and only for an account with one', async () => {
    const { wrapper } = mountForm(buildUser())
    expect(wrapper.find('[data-testid="account-email-password"]').exists()).toBe(false)

    await wrapper.get('[data-testid="account-email"]').setValue('new@example.com')

    expect(wrapper.find('[data-testid="account-email-password"]').exists()).toBe(true)
  })

  it('never asks a social-only account for a password', async () => {
    const { wrapper } = mountForm(buildUser({ hasPassword: false }))

    await wrapper.get('[data-testid="account-email"]').setValue('new@example.com')

    expect(wrapper.find('[data-testid="account-email-password"]').exists()).toBe(false)
  })

  it('requests the change and tells the user to check the new inbox', async () => {
    const { wrapper, account } = mountForm(buildUser())

    await wrapper.get('[data-testid="account-email"]').setValue('new@example.com')
    await wrapper.get('[data-testid="account-email-password"]').setValue('hunter22!')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(account.changeEmail).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: 'hunter22!',
    })
    expect(account.updateAccount).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="account-email-pending"]').text()).toContain('new@example.com')
    expect((wrapper.get('[data-testid="account-email"]').element as HTMLInputElement).value).toBe(
      'rocky@example.com',
    )
  })
})
