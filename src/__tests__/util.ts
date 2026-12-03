/** Mints a test JWT (dummy signature) for the given user. */
export const jwtFor = (email: string, accountID: number, exp = 4102444800): string =>
  `h.${btoa(JSON.stringify({ exp, e: email, account_id: accountID }))}.dummy_signature_for_testing`

/** An unexpiring test JWT for sancho@example.com (account 1). */
export const JWT = jwtFor('sancho@example.com', 1)
