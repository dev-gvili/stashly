import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

/**
 * Signs a cookie value the same way better-auth / better-call does:
 *   signedValue = value + "." + base64(HMAC-SHA256(value, secret))
 *
 * NOTE: Do NOT encodeURIComponent — Playwright sends the value verbatim in
 * the Cookie header, so percent-encoding would break signature verification.
 */
async function signCookieValue(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  const base64Sig = Buffer.from(signature).toString('base64')
  return `${value}.${base64Sig}`
}

/** Writes a Playwright storageState signed in with this session token. */
export async function writeSessionFile(file: string, token: string) {
  // better-auth reads the `better-auth.session_token` cookie and validates it as
  // a signed cookie (HMAC-SHA256 with BETTER_AUTH_SECRET): token + "." +
  // base64(HMAC-SHA256(token, secret)), raw, not percent-encoded.
  const signedToken = await signCookieValue(token, process.env.BETTER_AUTH_SECRET!)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(
    file,
    JSON.stringify(
      {
        cookies: [
          {
            name: 'better-auth.session_token',
            value: signedToken,
            domain: 'localhost',
            path: '/',
            httpOnly: true,
            secure: false,
            sameSite: 'Lax',
          },
        ],
        origins: [],
      },
      null,
      2,
    ),
  )
}
