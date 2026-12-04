import { defineStore } from 'pinia'
import { Err, Ok, type Result } from 'ts-results'
import type { AccountState, APIResponse, Errors } from '@/stores/types'
import {
  userFromJSON,
  type ForgotPasswordJSONUp,
  type SignUpJSONUp,
  type ChangeEmailJSONUp,
  type UserJSONDown,
  type UserJSONUp,
  type VerifyAccountJSONUp,
  type VerifyLoginChangeJSONUp,
} from '@/stores/coding'
import type { NotificationPreferences, User } from '@/types'
import { refreshSession, request, requestJSON } from '@/stores/modules/root'
import {
  anythingToError,
  ignoreAPIResponseBodyOrReturnErrors,
  ignoreResponseBody,
  loadAPIResponseBodyOrReturnErrors,
  loadAPIResponseBodyOrThrowErrors,
} from '@/stores/utils'
import { ExpectedError, notifySentry } from '@/utils/errors'
import { applyLocale, global } from '@/i18n'
import { useAuthStore } from '@/stores/modules/auth'

const initialState: AccountState = {
  currentUser: null,
  currentUserLoading: false,
  currentUserError: null,
}

export const useAccountStore = defineStore('account', {
  state: () => ({ ...initialState }),
  actions: {
    reset(): void {
      this.$patch(initialState)
    },

    setCurrentUser(user: User): void {
      this.$patch({
        currentUser: user,
        currentUserError: null,
        currentUserLoading: false,
      })
      // Once authenticated, the account's saved language is the source of truth.
      if (user.locale) applyLocale(user.locale)
    },

    /**
     * Creates a new, unverified user without a password. The response carries
     * no tokens or user data — the user chooses a password and logs in by
     * following the emailed link (see {@link verifyAccount}).
     *
     * @param signUp The signup attributes (login, name, locale).
     * @throws If an HTTP error occurs, or an {@link ExpectedError} if the address
     * is awaiting verification.
     */

    async signUp(signUp: SignUpJSONUp): Promise<Result<void, Errors>> {
      const auth = useAuthStore()

      auth.reset()

      try {
        const response: APIResponse<unknown> = await requestJSON({
          method: 'post',
          path: '/signup',
          body: { ...signUp },
          unauthenticated: true,
          skipResetAuth: true,
        })
        // The address belongs to an account still awaiting verification.
        if (!response.ok && response.val.response.status === 403) {
          throw new ExpectedError(global.t('auth.signUp.awaitingVerification'))
        }
        const result = ignoreAPIResponseBodyOrReturnErrors(response)
        if (result.ok) return Ok.EMPTY
        return new Err(result.val)
      } catch (error) {
        this.reset()
        auth.reset()
        throw error
      }
    },

    /**
     * Verifies a newly-created user account using a key from the verification
     * email, sets the password the user chose, and logs them in.
     *
     * @param key The verification key from the email link.
     * @param password The password to set on the account.
     * @returns A Result containing nothing if successful, or the validation
     * errors if failed.
     * @throws If an HTTP error occurs.
     */

    async verifyAccount(key: string, password: string): Promise<Result<void, Errors>> {
      const auth = useAuthStore()
      const body: VerifyAccountJSONUp = { key, password }
      const response: APIResponse<UserJSONDown> = await requestJSON({
        method: 'post',
        path: '/verify-account',
        body: { ...body },
        unauthenticated: true,
        skipResetAuth: true,
      })
      const result = loadAPIResponseBodyOrReturnErrors(response)
      if (!result.ok) return new Err(result.val)
      auth.setTokens(response.val.response, result.val)
      this.setCurrentUser(userFromJSON(result.val))
      return Ok.EMPTY
    },

    /**
     * Asks to change the account's email. The address changes only after the
     * link emailed to the new one is confirmed (see {@link verifyLoginChange}).
     *
     * @param change The new email and, when the account has a password, the
     * current password.
     * @returns A Result containing nothing if the confirmation email was sent,
     * or the validation errors (keyed `email` and `password`) if refused.
     * @throws If an HTTP error occurs.
     */

    async changeEmail({ email, password }: ChangeEmailJSONUp): Promise<Result<void, Errors>> {
      // A wrong password answers 401, which the default handling would treat as
      // a dead session, so the request opts out of it and the access token is
      // refreshed up front instead.
      const auth = useAuthStore()
      const principal = auth.accountID
      await refreshSession()
      // Adopting another account's session reloads the page; never act as that account.
      if (auth.accountID !== principal) return new Promise<never>(() => undefined)
      const response: APIResponse<unknown> = await requestJSON({
        method: 'post',
        path: '/change-login',
        body: { login: email, ...(password ? { password } : {}) },
        skipResetAuth: true,
      })
      if (!response.ok && response.val.body.errors) {
        const fields = Object.entries(response.val.body.errors)
        return new Err(Object.fromEntries(fields.map(([k, v]) => [k === 'login' ? 'email' : k, v])))
      }
      return ignoreAPIResponseBodyOrReturnErrors(response)
    },

    /**
     * Confirms an email change using a key from the confirmation email, then
     * reloads the account if someone is logged in.
     *
     * @param key The key from the email link.
     * @returns A Result containing nothing if successful, or the validation
     * errors if failed.
     * @throws If an HTTP error occurs.
     */

    async verifyLoginChange(key: string): Promise<Result<void, Errors>> {
      const body: VerifyLoginChangeJSONUp = { key }
      const response: APIResponse<unknown> = await requestJSON({
        method: 'post',
        path: '/verify-login-change',
        body: { ...body },
        unauthenticated: true,
        skipResetAuth: true,
      })
      const result = ignoreAPIResponseBodyOrReturnErrors(response)
      if (result.ok) await this.loadAccount()
      return result
    },

    /**
     * Generates a reset-password email.
     *
     * @param payload The user email address and Turnstile token.
     * @throws If an HTTP error occurs.
     */

    async forgotPassword(payload: ForgotPasswordJSONUp): Promise<void> {
      const response = await request({
        method: 'post',
        path: '/password-resets',
        body: { ...payload },
      })
      ignoreResponseBody(response)
    },

    /**
     * Resets a user password using a token from a reset-password email.
     *
     * @param password The new user password.
     * @param token The token from the reset-password email.
     * @returns A Result containing nothing if successful, or the validation errors
     * if failed.
     * @throws If an HTTP error occurs.
     */

    async resetPassword({
      password,
      token,
    }: {
      password: string
      token: string
    }): Promise<Result<void, Errors>> {
      const response: APIResponse<void> = await requestJSON({
        method: 'post',
        path: '/reset-password',
        body: { key: token, password },
        unauthenticated: true,
        skipResetAuth: true,
      })
      return ignoreAPIResponseBodyOrReturnErrors(response)
    },

    /**
     * Loads the current user account to `currentUser`. Does nothing if not
     * logged in.
     *
     * @throws If an HTTP error occurs.
     */

    async loadAccount(): Promise<void> {
      const auth = useAuthStore()

      if (!auth.loggedIn) return

      this.$patch({
        currentUser: null,
        currentUserError: null,
        currentUserLoading: true,
      })
      try {
        const response = await requestJSON<UserJSONDown>({
          method: 'GET',
          path: '/account',
        })
        if (response.ok) {
          const body = loadAPIResponseBodyOrThrowErrors(response)
          this.setCurrentUser(userFromJSON(body))
        }
      } catch (error) {
        this.$patch({
          currentUser: null,
          currentUserLoading: false,
          currentUserError: anythingToError(error),
        })
        notifySentry(error)
      }
    },

    /**
     * Updates the User's profile (name, payment handles, locale).
     *
     * @param user The new user attributes.
     * @returns A Result containing nothing if successful, or the validation errors
     * if failed.
     * @throws If an HTTP error occurs.
     */

    async updateAccount(user: UserJSONUp): Promise<Result<void, Errors>> {
      const response = await requestJSON<UserJSONDown>({
        method: 'PATCH',
        path: '/account',
        body: { user },
      })
      const result = loadAPIResponseBodyOrReturnErrors(response)
      if (result.ok) {
        this.setCurrentUser(userFromJSON(result.val))
        return Ok.EMPTY
      }
      return new Err(result.val)
    },

    /**
     * Updates only the user's notification preferences.
     *
     * @param preferences The new per-event channel toggles.
     */
    async updateNotificationPreferences(preferences: NotificationPreferences): Promise<void> {
      const response = await requestJSON<UserJSONDown>({
        method: 'PATCH',
        path: '/account',
        body: { user: { notification_preferences: preferences } },
      })
      if (response.ok) {
        this.setCurrentUser(userFromJSON(loadAPIResponseBodyOrThrowErrors(response)))
      }
    },

    /**
     * Permanently dismisses the push priming banner for this account by stamping
     * `push_prompt_dismissed_at` server-side; refreshes the local user so the
     * banner stops showing on every device.
     */
    async dismissPushPrompt(): Promise<void> {
      const response = await requestJSON<UserJSONDown>({
        method: 'PATCH',
        path: '/account',
        body: { user: { dismiss_push_prompt: true } },
      })
      if (response.ok) {
        this.setCurrentUser(userFromJSON(loadAPIResponseBodyOrThrowErrors(response)))
      }
    },

    /**
     * Deletes the current User account.
     */

    async deleteAccount(): Promise<void> {
      const auth = useAuthStore()

      const response: Response = await request({
        method: 'delete',
        path: '/account',
      })
      ignoreResponseBody(response)
      this.reset()
      auth.reset()
    },
  },
})
