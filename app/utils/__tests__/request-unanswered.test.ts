import { describe, expect, it } from 'vitest'
import * as schemas from '@/schemas/api.schemas'
import {
  ACTION_INTENTS,
  unansweredProperties,
} from '@/utils/request-unanswered'

/** The browser's own errors are raised for real in `lost-connection.spec.ts`. */
interface Schema {
  shape?: { intent?: Schema }
  values?: Set<string>
  def?: { options?: Schema[] }
}
const valuesOf = (schema?: Schema): string[] => [
  ...(schema?.values ?? []),
  ...(schema?.def?.options ?? []).flatMap(valuesOf),
]
/** The `intent` values a route's input schema accepts, unions inside unions included. */
const intentsOf = (schema: unknown): string[] => {
  const { shape, def } = schema as Schema
  return shape?.intent
    ? valuesOf(shape.intent)
    : (def?.options ?? []).flatMap(intentsOf)
}

const offline = new TypeError('Failed to fetch')
const gateway = {
  status: 502,
  statusText: 'Bad Gateway',
  internal: false,
  data: 'proxy page',
}
const ask = (over: Partial<Parameters<typeof unansweredProperties>[0]> = {}) =>
  unansweredProperties({
    lost: 'action',
    error: offline,
    online: true,
    pattern: 'api/items',
    intent: 'trash_item',
    ...over,
  })

describe('unansweredProperties', () => {
  it('says what was asked for and how the answer was lost', () => {
    expect(ask()).toEqual({
      kind: 'action',
      reason: 'network',
      route_pattern: 'api/items',
      intent: 'trash_item',
    })
    expect(ask({ online: false }).reason).toBe('offline')
    expect(ask({ error: gateway })).toMatchObject({
      reason: 'gateway',
      status: 502,
    })
    expect(
      ask({ error: new Error('Unable to decode turbo-stream response') }).reason
    ).toBe('cut_off')
  })

  it('names a page that never opened a navigation', () => {
    expect(ask({ lost: null, intent: null })).toEqual({
      kind: 'navigation',
      reason: 'network',
      route_pattern: 'api/items',
    })
  })

  it('never passes on text it does not know', () => {
    expect(ask({ intent: 'tax-return.pdf' }).intent).toBe('other')
    expect(
      JSON.stringify(ask({ error: { ...gateway, data: 'tax-return.pdf' } }))
    ).not.toContain('tax-return')
  })
})

describe('ACTION_INTENTS', () => {
  it('knows every intent our API routes accept', () => {
    const accepted = Object.entries(schemas).flatMap(([name, schema]) =>
      name.endsWith('Input') ? intentsOf(schema) : []
    )
    expect(accepted.length).toBeGreaterThan(80)
    expect(accepted.filter((intent) => !ACTION_INTENTS.has(intent))).toEqual([])
  })
})
