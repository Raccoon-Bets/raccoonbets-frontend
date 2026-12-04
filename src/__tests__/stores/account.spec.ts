import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import config from '@/config'
import { useAccountStore } from '@/stores/modules/account'
import { useAuthStore } from '@/stores/modules/auth'
import { ExpectedError } from '@/utils/errors'

describe('account store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('signUp', () => {
    it('does not set tokens or user on success', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      vi.stubGlobal('fetch', fetchMock)

      const account = useAccountStore()
      const auth = useAuthStore()
      const result = await account.signUp({
        login: 'sancho@example.com',
        name: 'Sancho',
        locale: 'en',
        turnstile_token: 'test-token',
      })

      expect(result.ok).toBe(true)
      expect(auth.JWT).toBeNull()
      expect(account.currentUser).toBeNull()
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/signup'),
        expect.objectContaining({ method: 'post' }),
      )
    })

    it('returns validation errors on 422', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ errors: { login: ['is taken'] } }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )

      const account = useAccountStore()
      const result = await account.signUp({
        login: 'sancho@example.com',
        name: 'Sancho',
        locale: 'en',
        turnstile_token: 'test-token',
      })

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.val).toEqual({ login: ['is taken'] })
      }
    })
  })

  describe('signUp for an address awaiting verification', () => {
    it('throws an expected error pointing at the forgot-password page on 403', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error: 'awaiting verification' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )

      const account = useAccountStore()
      const attempt = account.signUp({
        login: 'sancho@example.com',
        name: 'Sancho',
        locale: 'en',
        turnstile_token: 'test-token',
      })

      await expect(attempt).rejects.toBeInstanceOf(ExpectedError)
      await expect(attempt).rejects.toThrow('Forgot your password?')
    })
  })

  describe('verifyAccount', () => {
    it('POSTs the key and chosen password to /verify-account and logs the user in', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            name: 'Sancho',
            email: 'sancho@example.com',
            has_password: true,
            passkeys: [],
            refresh_token: 'refresh',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json', Authorization: 'jwt-token' },
          },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const account = useAccountStore()
      const auth = useAuthStore()
      const result = await account.verifyAccount('the-key', 'hunter2hunter2')

      expect(result.ok).toBe(true)
      expect(fetchMock).toHaveBeenCalledWith(
        `${config.APIURL}/verify-account`,
        expect.objectContaining({
          method: 'post',
          body: JSON.stringify({ key: 'the-key', password: 'hunter2hunter2' }),
        }),
      )
      expect(auth.JWT).toBe('jwt-token')
      expect(auth.refreshToken).toBe('refresh')
      expect(account.currentUser?.email).toBe('sancho@example.com')
    })

    it('returns validation errors when the key is invalid', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ 'field-error': ['key', 'is invalid'] }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )

      const account = useAccountStore()
      const result = await account.verifyAccount('bad-key', 'hunter2hunter2')

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.val).toEqual({ key: ['is invalid'] })
      }
    })
  })

  describe('changeEmail', () => {
    const jsonResponse = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })

    it('POSTs the new email and password to /change-login', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 200))
      vi.stubGlobal('fetch', fetchMock)

      const result = await useAccountStore().changeEmail({
        email: 'new@example.com',
        password: 'hunter22!',
      })

      expect(result.ok).toBe(true)
      expect(fetchMock).toHaveBeenCalledWith(
        `${config.APIURL}/change-login`,
        expect.objectContaining({
          method: 'post',
          body: JSON.stringify({ login: 'new@example.com', password: 'hunter22!' }),
        }),
      )
    })

    it('returns a wrong-password 401 as a field error rather than ending the session', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse({ error: 'bad', 'field-error': ['password', 'invalid password'] }, 401),
          ),
      )

      const result = await useAccountStore().changeEmail({
        email: 'new@example.com',
        password: 'x',
      })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.val).toEqual({ password: ['invalid password'] })
    })

    it('files a rejected address under the email field', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          jsonResponse(
            {
              error: 'bad',
              'field-error': ['login', 'already an account with this login'],
            },
            422,
          ),
        ),
      )

      const result = await useAccountStore().changeEmail({ email: 'taken@example.com' })

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.val).toEqual({ email: ['already an account with this login'] })
    })
  })

  describe('verifyLoginChange', () => {
    it('POSTs the key to /verify-login-change', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      vi.stubGlobal('fetch', fetchMock)

      const result = await useAccountStore().verifyLoginChange('the-key')

      expect(result.ok).toBe(true)
      expect(fetchMock).toHaveBeenCalledWith(
        `${config.APIURL}/verify-login-change`,
        expect.objectContaining({ method: 'post', body: JSON.stringify({ key: 'the-key' }) }),
      )
    })
  })
})
