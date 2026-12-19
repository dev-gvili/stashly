/**
 * Makes the real PDFs the Tripwire tests read: Chromium prints these pages, so
 * the files have a real text layer. `payslip.pdf` is one page; `statement.pdf`
 * has three, with the IBAN on page 3. Every value is a published
 * test value (the documented example IBAN, the standard Visa test card, an
 * Israeli ID that passes its checksum, the 555 phone range).
 *
 *   node tests/e2e/assets/tripwire/make-fixture.mjs
 */
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const html = `<!doctype html><meta charset="utf-8"><body style="font:14px sans-serif;margin:40px">
<h1>Payslip, November 2026</h1>
<p>Employee: Dana Levi. Date of birth: 14 March 1988.</p>
<p>Israeli ID number 039337423. Contact: dana.levi@example.com, phone 052-555-1234.</p>
<p>Salary is paid to IBAN GB82 WEST 1234 5698 7654 32 and the company card 4111 1111 1111 1111 is used for expenses.</p>
<p>Address: 12 Herzl Street, Tel Aviv. Please keep this document confidential.</p>`

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL })
const page = await browser.newPage()
await page.setContent(html)
await page.pdf({
  path: fileURLToPath(new URL('./payslip.pdf', import.meta.url)),
  format: 'A4',
})
const pages = `<!doctype html><meta charset="utf-8"><body style="font:14px sans-serif;margin:40px">
<section style="break-after:page"><h1>Account statement</h1><p>Page one: opening notes and the table of contents.</p></section>
<section style="break-after:page"><h1>Transactions</h1><p>Page two: no personal data on this page.</p></section>
<section><h1>Payment details</h1><p>Page three: pay to IBAN GB82 WEST 1234 5698 7654 32 before the end of the month.</p></section>`
await page.setContent(pages)
await page.pdf({
  path: fileURLToPath(new URL('./statement.pdf', import.meta.url)),
  format: 'A4',
})
await browser.close()
