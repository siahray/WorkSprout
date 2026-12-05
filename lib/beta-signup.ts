// Validation for the public beta waitlist. Kept free of I/O so the server
// action and its test can share it. The database CHECK constraints in
// 20261209120000 are the real boundary for direct API writes.

export const BETA_EMAIL_MAX = 254
export const BETA_NAME_MAX = 120
export const BETA_PROFESSION_MAX = 120
export const BETA_SOURCE_MAX = 60

export type BetaSignupInput = {
  fullName: string
  email: string
  profession: string
  source: string
}

/** First problem with the input, or null when it is acceptable. */
export function betaSignupError(input: BetaSignupInput): string | null {
  const { fullName, email, profession, source } = input

  if (!email || email.length > BETA_EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address.'
  }
  if (!profession) return 'Tell us what you do — it helps us plan the beta.'
  if (profession.length > BETA_PROFESSION_MAX) return 'Keep that answer under 120 characters.'
  if (fullName.length > BETA_NAME_MAX) return 'Keep your name under 120 characters.'
  if (!source || source.length > BETA_SOURCE_MAX) {
    return 'Something went wrong — reload the page and try again.'
  }

  return null
}
