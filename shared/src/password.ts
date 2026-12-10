/**
 * Staff passwords: salted PBKDF2-SHA256 through Web Crypto, which both browsers and Node have.
 * Stored as "pbkdf2-sha256$<iterations>$<salt base64>$<hash base64>".
 */

const ITERATIONS = 600_000
const SALT_BYTES = 16
const HASH_BITS = 256

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128

/** Shared password of the staff accounts in the browser-only demo (GitHub Pages). */
export const DEMO_PASSWORD = 'hb1234#'
/** hashPassword(DEMO_PASSWORD), computed once so seeding stays synchronous. */
export const DEMO_PASSWORD_HASH = 'pbkdf2-sha256$600000$5fjCgJV2QWMWXmBV3S2WFQ==$vOC933PKJyxSiuxM+77sJxr4anRD4TRcToKmpyXUSdU='
/** Hash of the earlier demo password, demo1234: browser data saved with it is moved to the new one. */
export const OLD_DEMO_PASSWORD_HASH = 'pbkdf2-sha256$600000$SIYTDMAW1NfKyIQ0ADUujA==$JZ1xrYPpGne/sxQH+AJ0vBowuxDh3RGTsyz73/dE5+E='

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, HASH_BITS)
  return new Uint8Array(bits)
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  return `pbkdf2-sha256$${ITERATIONS}$${b64(salt)}$${b64(await derive(password, salt, ITERATIONS))}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split('$')
  if (scheme !== 'pbkdf2-sha256' || !iter || !salt || !hash) return false
  const want = unb64(hash)
  const got = await derive(password, unb64(salt), Number(iter))
  // Compare every byte, so the time taken does not reveal where they differ.
  let diff = want.length ^ got.length
  for (let i = 0; i < want.length; i++) diff |= want[i] ^ (got[i] ?? 0)
  return diff === 0
}

/** Why a new password is not acceptable, or null when it is. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`
  if (password.toLowerCase() === DEMO_PASSWORD) return 'Choose a password other than the demo one.'
  return null
}

/** A random 12-character temporary password, without look-alike characters (0/O, 1/l/I). */
export function randomPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const out: string[] = []
  // Reject bytes above the largest multiple of the alphabet size, so every character is equally likely.
  const limit = 256 - (256 % alphabet.length)
  while (out.length < 12) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && out.length < 12) out.push(alphabet[b % alphabet.length])
    }
  }
  return out.join('')
}
