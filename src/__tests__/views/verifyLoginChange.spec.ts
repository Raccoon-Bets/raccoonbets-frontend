import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { createRouter, createMemoryHistory } from 'vue-router'
import { Ok } from 'ts-results'
import PrimeVue from 'primevue/config'
import VerifyLoginChange from '@/views/auth/verifyLoginChange.vue'
import { useAccountStore } from '@/stores/modules/account'
import i18n from '@/i18n'

async function mountView() {
  const pinia = createTestingPinia({ createSpy: vi.fn })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/verify-login-change/:key?', component: VerifyLoginChange }],
  })
  await router.push('/verify-login-change?key=abc')
  const wrapper = mount(VerifyLoginChange, {
    global: { plugins: [pinia, i18n, router, PrimeVue] },
  })
  return { wrapper, account: useAccountStore(pinia) }
}

describe('verifyLoginChange.vue', () => {
  it('waits for the Confirm button before sending the key', async () => {
    const { wrapper, account } = await mountView()
    vi.mocked(account.verifyLoginChange).mockResolvedValue(Ok.EMPTY)
    await flushPromises()

    expect(account.verifyLoginChange).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="verify-login-change-confirm"]').trigger('click')
    await flushPromises()

    expect(account.verifyLoginChange).toHaveBeenCalledWith('abc')
    expect(wrapper.find('[data-testid="verify-login-change-success"]').exists()).toBe(true)
  })
})
