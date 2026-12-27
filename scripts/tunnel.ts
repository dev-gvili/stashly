/**
 * Opens the dev tunnel, letting only one Google account through.
 *
 *   pnpm tunnel
 *
 * The account comes from TUNNEL_ALLOWED_EMAIL in `.env`, because this repo is
 * public. ngrok can't read variables in a policy file, so this fills
 * `.ngrok/traffic-policy.yml` into an ignored copy and starts ngrok with it.
 * Without the variable nothing starts: an open tunnel would expose the dev app.
 */
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const TUNNEL_URL = 'https://powerful-current-satyr.ngrok-free.app'
const TEMPLATE = '.ngrok/traffic-policy.yml'
const FILLED = '.ngrok/traffic-policy.local.yml'
const PLACEHOLDER = '__TUNNEL_ALLOWED_EMAIL__'

const email = process.env.TUNNEL_ALLOWED_EMAIL?.trim()
// Also keeps quotes out of the policy's expression.
if (!email || !/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email)) {
  console.error('[tunnel] Set TUNNEL_ALLOWED_EMAIL in .env to the Google account that may open the tunnel.')
  process.exit(1)
}

const template = readFileSync(TEMPLATE, 'utf8')
if (!template.includes(PLACEHOLDER)) {
  console.error(`[tunnel] ${TEMPLATE} has no ${PLACEHOLDER}, so nothing would limit who gets in.`)
  process.exit(1)
}
writeFileSync(FILLED, template.replaceAll(PLACEHOLDER, email))

// A shell, so that an ngrok installed as a .cmd shim also starts on Windows.
const ngrok = spawn(`ngrok http 80 --url ${TUNNEL_URL} --traffic-policy-file ${FILLED}`, {
  shell: true,
  stdio: 'inherit',
})
ngrok.on('exit', (code) => process.exit(code ?? 1))
