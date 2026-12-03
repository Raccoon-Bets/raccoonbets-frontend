import { createHash, randomBytes } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { z } from 'zod'
import { API_HOST, expect, extractEmailPath, fetchLastEmail } from './fixtures'

// The seeded group and users from the backend's Cypress::Reset middleware.
export const APEX_URL = 'http://lvh.me:4173'
export const GROUP_URL = 'http://cypress-den.lvh.me:4173'
export const ADMIN = { email: 'cypress@example.com', name: 'Cypress User' }
export const MEMBER = { email: 'cypress2@example.com', name: 'Cypress Friend' }
export const PASSWORD = 'supersecret'
export const GROUP = { name: 'Cypress Den', slug: 'cypress-den' }

const TURNSTILE_BUDGET_MS = 20_000

/** Waits for a Turnstile response before submitting the form. */
export async function clickTurnstileSubmit(submit: Locator): Promise<void> {
  await expect(submit.page().locator('input[name="cf-turnstile-response"]')).not.toHaveValue('', {
    timeout: TURNSTILE_BUDGET_MS,
  })
  await submit.click()
}

/** Submits a Turnstile-gated form and waits for its result. */
export async function submitAndConfirm(
  submit: Locator,
  confirmed: () => Promise<void>,
): Promise<void> {
  await clickTurnstileSubmit(submit)
  await expect(confirmed).toPass({ timeout: TURNSTILE_BUDGET_MS })
}

/** Logs in on the group subdomain and waits for the feed to load. */
export async function logInToGroup(page: Page, email: string): Promise<void> {
  await page.goto(`${GROUP_URL}/login`)
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(PASSWORD)
  await submitAndConfirm(page.getByTestId('login-submit'), async () => {
    await expect(page.getByTestId('feed-title')).toBeVisible({ timeout: 5000 })
  })
}

/** Logs in on the apex and waits to land on the groups page. */
export async function logInOnApex(
  page: Page,
  email: string,
  password: string = PASSWORD,
): Promise<void> {
  await page.goto(`${APEX_URL}/login`)
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(password)
  await submitAndConfirm(page.getByTestId('login-submit'), async () => {
    await page.waitForURL(`${APEX_URL}/groups`, { timeout: 5000 })
  })
}

/**
 * Logs out through the user menu: loads the host's root view (the group feed, the join screen,
 * or the apex landing — all render the menu) and clicks "Log out".
 */
export async function logOut(page: Page, host: string = GROUP_URL): Promise<void> {
  await page.goto(`${host}/`)
  await page.getByTestId('current-user-email').click()
  // The menu popup's enter animation can keep the item's bounding box moving past
  // Playwright's stability check under load; once visible it is hit-testable.
  const logoutItem = page.getByTestId('logout-button')
  await expect(logoutItem).toBeVisible()
  await logoutItem.click({ force: true })
  await page.waitForURL('**/login')
}

/** Chooses `password` on the verify-account page that is showing, which logs the user in. */
export async function chooseVerificationPassword(
  page: Page,
  password: string = PASSWORD,
): Promise<void> {
  await page.getByTestId('verify-account-password').fill(password)
  await page.getByTestId('verify-account-password-confirmation').fill(password)
  await page.getByTestId('verify-account-submit').click()
}

/**
 * Signs up a new user on the apex, follows the emailed link, and chooses a password there.
 * Leaves the user logged in on the groups page.
 */
export async function signUpAndVerify(page: Page, name: string, email: string): Promise<void> {
  await page.goto(`${APEX_URL}/signup`)
  await page.getByTestId('signup-name').fill(name)
  await page.getByTestId('signup-email').fill(email)
  await submitAndConfirm(page.getByTestId('signup-submit'), async () => {
    await expect(page.getByTestId('signup-success')).toBeVisible({ timeout: 5000 })
  })

  const verification = await fetchLastEmail()
  expect(verification).not.toBeNull()
  await page.goto(extractEmailPath(verification!, APEX_URL))
  await chooseVerificationPassword(page)
  await page.waitForURL(`${APEX_URL}/groups`)
}

/**
 * Signs up and verifies a brand-new user (who ends up logged in), then visits the seeded group's subdomain and requests
 * to join. Leaves the requester logged in on the join screen with the pending notice showing.
 */
export async function signUpAndRequestToJoin(
  page: Page,
  name: string,
  email: string,
): Promise<void> {
  await signUpAndVerify(page, name, email)

  // A non-member visiting the group's subdomain is routed to the join screen.
  await page.goto(`${GROUP_URL}/`)
  await page.waitForURL(`${GROUP_URL}/join`)
  await page.getByTestId('join-request-button').click()
  await expect(page.getByTestId('join-requested')).toBeVisible()
}

/**
 * As the logged-in admin, invites `email` from the members page and resolves to the emailed
 * invitation link as a path relative to the apex.
 */
export async function sendInvitation(page: Page, email: string): Promise<string> {
  await page.goto(`${GROUP_URL}/members`)
  await page.getByTestId('invitation-email').fill(email)
  await page.getByTestId('invitation-submit').click()
  await expect(page.getByTestId('invitations').locator('li', { hasText: email })).toBeVisible()

  const invitation = await fetchLastEmail()
  expect(invitation).not.toBeNull()
  return extractEmailPath(invitation!, APEX_URL)
}

/**
 * Adds a brand-new user to the seeded group via an emailed invitation: the admin sends the
 * invite, then the invitee signs up, verifies, logs in, and accepts. Leaves the invitee logged
 * in on the group feed.
 */
export async function joinViaInvitation(page: Page, name: string, email: string): Promise<void> {
  await logInToGroup(page, ADMIN.email)
  const invitePath = await sendInvitation(page, email)
  await logOut(page)

  await signUpAndVerify(page, name, email)
  await page.goto(APEX_URL + invitePath)
  await page.getByTestId('invitation-accept').click()
  await page.waitForURL(`${GROUP_URL}/`)
  await expect(page.getByTestId('feed-title')).toBeVisible()
}

/**
 * Formats a time `minutesFromNow` as the DatePicker's input value, matching the en-US locale
 * format the picker derives via Intl (`mm/dd/yyyy hh:mm AM/PM`, local 12-hour).
 */
export function locksAtValue(minutesFromNow: number): string {
  const date = new Date(Date.now() + minutesFromNow * 60_000)
  const pad = (part: number) => String(part).padStart(2, '0')
  const hours24 = date.getHours()
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  const meridiem = hours24 < 12 ? 'AM' : 'PM'
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${String(date.getFullYear())} ${pad(
    hours12,
  )}:${pad(date.getMinutes())} ${meridiem}`
}

/**
 * Fills a PrimeVue InputNumber by typing: the component only parses keystrokes
 * and paste events, so Playwright's `fill()` would leave its model stale.
 */
export async function fillNumberInput(input: Locator, value: string): Promise<void> {
  await input.click()
  await input.press('ControlOrMeta+a')
  await input.pressSequentially(value)
  await input.blur()
}

/**
 * Creates a market from the feed and resolves to its ID once the app lands on the new market's
 * detail page. Defaults to the form's YES/NO outcomes and the creator as oracle; pass
 * `outcomes` for a custom set and `oracleName` to delegate resolution.
 */
export async function createMarket(
  page: Page,
  title: string,
  options: { outcomes?: string[]; oracleName?: string; openEnded?: boolean } = {},
): Promise<number> {
  await page.goto(`${GROUP_URL}/markets/new`)
  await page.getByTestId('market-title').fill(title)
  if (options.openEnded === true) {
    await page.getByTestId('market-kind').click()
    await page.getByRole('option', { name: /Open-ended/ }).click()
  } else {
    await page.getByTestId('market-locks-at').fill(locksAtValue(30))
  }
  for (const [index, name] of (options.outcomes ?? []).entries()) {
    if (index >= 2) await page.getByTestId('market-add-outcome').click()
    await page.getByTestId(`market-outcome-${String(index)}`).fill(name)
  }
  if (options.oracleName !== undefined) {
    await page.getByTestId('market-oracle').click()
    await page.getByRole('option', { name: options.oracleName }).click()
  }
  await page.getByTestId('market-submit').click()

  await page.waitForURL(/\/markets\/\d+(?:-[^/]*)?$/)
  await expect(page.getByTestId('market-detail-title')).toHaveText(title)
  const match = /\/markets\/(\d+)(?:-[^/]*)?$/.exec(page.url())
  if (!match) throw new Error(`Not on a market detail page: ${page.url()}`)
  return Number(match[1])
}

/** Takes a position of `amount` (decimal major units) on the named outcome of a market. */
export async function placePosition(
  page: Page,
  marketId: number,
  outcomeName: string,
  amount: string,
): Promise<void> {
  await page.goto(`${GROUP_URL}/markets/${String(marketId)}`)
  await page.getByTestId('order-slip').getByLabel(outcomeName, { exact: true }).check()
  await fillNumberInput(page.getByTestId('position-amount'), amount)
  await page.getByTestId('position-submit').click()
  // The cancel button only renders once the taken position is reflected.
  await expect(page.getByTestId('position-cancel')).toBeVisible()
}

/**
 * Forces the market's `locks_at` into the past via the backend's cypress-only time-travel helper
 * (`GET /__cypress__/lock_market?id=`). The market create form has minute granularity, so waiting
 * out a real lock would add a flaky minute per test.
 */
export async function lockMarket(marketId: number): Promise<void> {
  const response = await fetch(`${API_HOST}/__cypress__/lock_market?id=${String(marketId)}`)
  if (!response.ok) throw new Error(`lock_market failed with status ${String(response.status)}`)
}

/** Resolves a locked market to the named outcome and waits to land back on the market detail. */
export async function resolveMarket(
  page: Page,
  marketId: number,
  outcomeName: string,
): Promise<void> {
  await page.goto(`${GROUP_URL}/markets/${String(marketId)}/resolve`)
  await page.getByTestId('resolve-form').getByLabel(outcomeName, { exact: true }).check()
  await page.getByTestId('resolve-submit').click()
  await page.waitForURL(new RegExp(`/markets/${String(marketId)}(?:-[^/]*)?$`))
  await expect(page.getByTestId('market-resolved')).toBeVisible()
}

/**
 * Runs the whole Flow B trading round: the admin creates a YES/NO market and takes a $1 position
 * on YES, the member takes a $1 position on NO, the market locks, and the admin (as oracle)
 * resolves YES. Leaves the admin logged in on the resolved market's detail page and returns the
 * market's ID.
 */
export async function runTradingRound(page: Page, title: string): Promise<number> {
  await logInToGroup(page, ADMIN.email)
  const marketId = await createMarket(page, title)
  await placePosition(page, marketId, 'YES', '1')
  await logOut(page)

  await logInToGroup(page, MEMBER.email)
  await placePosition(page, marketId, 'NO', '1')
  await logOut(page)

  await lockMarket(marketId)

  await logInToGroup(page, ADMIN.email)
  await resolveMarket(page, marketId, 'YES')
  return marketId
}

/** Where the stand-in assistant receives its OAuth authorization response. */
export const ASSISTANT_CALLBACK = 'https://assistant.example/callback'

function mcpResource(): string {
  return `${API_HOST}/mcp`
}

/** An assistant's OAuth client and PKCE verifier, plus the consent page it sends the member to. */
export interface AssistantConnection {
  clientID: string
  verifier: string
  consentURL: string
}

/**
 * Registers a stand-in assistant as a public OAuth client named `name` and starts an
 * authorization asking for read and write access, as ChatGPT or Claude would.
 */
export async function startAssistantConnection(name: string): Promise<AssistantConnection> {
  const registration = await fetch(`${API_HOST}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [ASSISTANT_CALLBACK],
      token_endpoint_auth_method: 'none',
    }),
  })
  const { client_id: clientID } = z
    .object({ client_id: z.string() })
    .parse(await registration.json())
  const verifier = randomBytes(48).toString('base64url')
  const query = new URLSearchParams({
    client_id: clientID,
    redirect_uri: ASSISTANT_CALLBACK,
    resource: mcpResource(),
    response_type: 'code',
    scope: 'mcp:read mcp:write',
    state: 'browser-state',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  const response = await fetch(`${API_HOST}/oauth/authorize?${query.toString()}`, {
    redirect: 'manual',
  })
  const consentURL = response.headers.get('location')
  if (!consentURL) throw new Error(`Authorization failed: ${await response.text()}`)
  return { clientID, verifier, consentURL }
}

/** Exchanges the authorization code the consent page sent the assistant for an access token. */
export async function exchangeAssistantCode(
  { clientID, verifier }: AssistantConnection,
  code: string,
): Promise<string> {
  const response = await fetch(`${API_HOST}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientID,
      code,
      code_verifier: verifier,
      redirect_uri: ASSISTANT_CALLBACK,
      resource: mcpResource(),
    }),
  })
  return z.object({ access_token: z.string() }).parse(await response.json()).access_token
}

/** Calls an MCP tool with no arguments as the assistant holding `token`. */
export async function callAssistantTool(token: string, tool: string): Promise<Response> {
  return fetch(mcpResource(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: {} },
    }),
  })
}
