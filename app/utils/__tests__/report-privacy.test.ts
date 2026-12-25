import { describe, expect, it } from 'vitest'
import { withoutPrivateCrumb, withoutPrivateText } from '@/utils/report-privacy'

const ORIGIN = 'https://stashly.example'
const crumb = (
  category: string,
  message: string,
  data?: Record<string, unknown>
) =>
  withoutPrivateCrumb(
    { timestamp: '2026-12-25T00:00:00Z', category, message, data },
    ORIGIN
  )

describe('withoutPrivateText', () => {
  it("drops the page title, which holds the person's name", () => {
    const event = withoutPrivateText({
      name: 'x',
      context: {
        page_title: "Stashly - Dana's Stash",
        $current_url: `${ORIGIN}/a`,
      },
    })
    expect(event).toEqual({
      name: 'x',
      context: { $current_url: `${ORIGIN}/a` },
    })
  })

  it('drops the search text the last page left in the referrer', () => {
    const event = withoutPrivateText({
      context: { $referrer: `${ORIGIN}/me/stash/search?q=divorce#x` },
    })
    expect(event.context).toEqual({ $referrer: `${ORIGIN}/me/stash/search` })
    expect(
      withoutPrivateText({ context: { $referrer: '$direct' } }).context
    ).toEqual({ $referrer: '$direct' })
  })
})

describe("the first visit's referrer, which rides on every event", () => {
  it('loses its query too', () => {
    const event = withoutPrivateText({
      payload: {
        $initial_referrer: `${ORIGIN}/me/stash/search?q=divorce`,
        count: 2,
      },
    })
    expect(event.payload).toEqual({
      $initial_referrer: `${ORIGIN}/me/stash/search`,
      count: 2,
    })
  })
})

describe('withoutPrivateCrumb', () => {
  it('drops console lines, which name files', () => {
    expect(crumb('console', 'ocr failed tax-return.pdf')).toBeNull()
  })

  it("keeps where a click landed, without the button's label", () => {
    const selector =
      'div.card > button#menu[type="button"][aria-label="Select tax "2024"].pdf"] > svg.icon'
    expect(crumb('ui.click', selector)?.message).toBe(
      'div.card > button#menu[type="button"] > svg.icon'
    )
  })

  it('keeps only the host of a request to storage, whose path is the file', () => {
    const url = 'https://bucket.fly.storage.tigris.dev/item/tax-return.pdf'
    const kept = crumb('http', `PUT ${url}`, {
      method: 'PUT',
      url,
      status: 403,
    })
    expect(kept).toMatchObject({
      message: 'PUT https://bucket.fly.storage.tigris.dev',
      data: {
        method: 'PUT',
        url: 'https://bucket.fly.storage.tigris.dev',
        status: 403,
      },
    })
  })

  it('keeps our own requests and log lines whole', () => {
    const url = `${ORIGIN}/api/items`
    expect(
      crumb('http', `POST ${url}`, { method: 'POST', url, status: 500 })
        ?.message
    ).toBe(`POST ${url}`)
    expect(crumb('navigation', 'push', { from: '/a', to: '/b' })?.data).toEqual(
      { from: '/a', to: '/b' }
    )
  })
})
