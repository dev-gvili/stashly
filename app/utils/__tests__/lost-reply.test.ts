import { describe, expect, it } from 'vitest'
import { data, type DataStrategyResult } from 'react-router'
import { actionName, apiRouteModules, isLostReply, keepPageOnLostReply, lossReason, LOST_REPLY_MESSAGE, pageOnScreen, setPageOnScreen } from '@/utils/lost-reply'

/** The browser's own messages are checked in `lost-connection.spec.ts`. */
const PAGE = 'http://localhost/usr_1/stash/folders/item_f?layout=grid'
const lost = new TypeError('Failed to fetch')
const failed = (error: unknown): Record<string, DataStrategyResult> => ({ route: { type: 'error', result: error } })
const ask = (method: string, url: string, results = failed(lost)) =>
  keepPageOnLostReply(results, { method, url, pageUrl: PAGE })

describe('isLostReply', () => {
  it.each(['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
    'knows a browser reporting "%s"',
    (message) => expect(isLostReply(new TypeError(message))).toBe(true)
  )

  it.each([502, 503, 504])('knows a proxy answering %i for a server that is away', (status) => {
    expect(isLostReply({ status, statusText: '', internal: false, data: '' })).toBe(true)
  })

  it('leaves our own bugs and our own answers alone', () => {
    expect(isLostReply(new TypeError('x is not a function'))).toBe(false)
    expect(isLostReply(new Error('Failed to fetch the plan'))).toBe(false)
    expect(isLostReply({ status: 500, statusText: '', internal: false, data: '' })).toBe(false)
    expect(isLostReply({ status: 404, statusText: '', internal: false, data: '' })).toBe(false)
  })
})

describe('keepPageOnLostReply', () => {
  it('answers a lost action like a refusal, so no error screen replaces the page', () => {
    const { results, lost: kind } = ask('POST', 'http://localhost/api/items')
    expect(results.route).toEqual({ type: 'data', result: { success: false, error: LOST_REPLY_MESSAGE } })
    expect(kind).toBe('action')
  })

  it('finds the error inside the wrapper the router puts around an action', () => {
    expect(ask('POST', 'http://localhost/api/items', failed(data(lost, 500))).results.route.type).toBe('data')
  })

  it('keeps the open page when only its own reload is lost', () => {
    const { results, lost: kind } = ask('GET', PAGE)
    expect(results).toEqual({})
    expect(kind).toBe('page')
  })

  it('hands back the error of a page that never opened, so it can be counted', () => {
    expect(ask('GET', 'http://localhost/usr_1/stash/folders/item_other').error).toBe(lost)
  })

  it('never shows one folder under the address of another', () => {
    expect(ask('GET', 'http://localhost/usr_1/stash/folders/item_other?layout=grid').results.route.type).toBe('error')
    expect(ask('GET', PAGE.replace('grid', 'list')).results.route.type).toBe('error')
  })

  it('knows Back from a reload, though the browser shows the new address first', () => {
    const target = 'http://localhost/usr_1/stash/folders/item_other?layout=grid'
    const lostGoingBack = () =>
      keepPageOnLostReply(failed(lost), { method: 'GET', url: target, pageUrl: pageOnScreen(target) }).results.route?.type
    setPageOnScreen('/usr_1/stash/folders/item_f?layout=grid')
    expect(lostGoingBack()).toBe('error')
    setPageOnScreen('/usr_1/stash/folders/item_other?layout=grid')
    expect(lostGoingBack()).toBeUndefined()
  })

  it('answers nothing for a lost /api load', () => {
    expect(ask('GET', 'http://localhost/api/shares?itemId=1').results.route).toEqual({ type: 'data', result: undefined })
  })

  it('passes everything else through untouched', () => {
    const results = { a: { type: 'data' as const, result: 1 }, b: { type: 'error' as const, result: new Error('bug') } }
    expect(ask('POST', 'http://localhost/api/items', results).results).toBe(results)
  })
})

describe('apiRouteModules', () => {
  it('lists what pages send requests to, not pages and not the Stripe webhook', () => {
    const route = (id: string) => ({ id, module: `/assets/${id}.js` })
    const routes = { a: route('routes/api/items'), b: route('stash-file'), c: route('routes/api/stripe') }
    expect(apiRouteModules({ routes })).toEqual(['/assets/routes/api/items.js'])
  })
})

describe('the notice\'s words', () => {
  it('names an action the way its button does, and any other from its intent', () => {
    expect(actionName('trash_items')).toBe('Move to trash')
    expect(actionName('rename_item')).toBe('Rename item')
    expect(actionName(null)).toBe('Your last action')
  })

  it('says how the reply was lost', () => {
    expect(lossReason(lost, false)).toBe('This device has no connection')
    expect(lossReason(lost, true)).toBe('No reply from the server')
    expect(lossReason({ status: 502, statusText: '', internal: false, data: '' }, true)).toBe('The server was unavailable (502)')
  })
})
