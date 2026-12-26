import { describe, expect, it } from 'vitest'
import {
  safeNextPath,
  signInPathFor,
  withoutShareIds,
} from '@/utils/share-paths'

describe('safeNextPath', () => {
  it('accepts a share link and a page inside it', () => {
    expect(safeNextPath('/s/sl_aB-9_x')).toBe('/s/sl_aB-9_x')
    expect(safeNextPath('/s/sl_a/items/item_b')).toBe('/s/sl_a/items/item_b')
  })

  it.each([
    null,
    '',
    '/',
    '//evil.example',
    '/s/',
    '/s//evil.example',
    'https://evil.example/s/sl_a',
    '/s/sl_a?x=1',
    '/s/sl_a#x',
    '/s/../auth/sign-out',
    '/\\evil.example',
    '/s/sl_a\n',
    'javascript:alert(1)',
    '/usr_1/stash',
  ])('refuses %j', (path) => expect(safeNextPath(path)).toBeNull())

  it('goes there and back through the sign-in address', () => {
    const url = new URL(signInPathFor('sl_a'), 'http://localhost')
    expect(url.pathname).toBe('/auth/sign-in')
    expect(safeNextPath(url.searchParams.get('next'))).toBe('/s/sl_a')
  })
})

describe('withoutShareIds', () => {
  it('removes the id from every address in a report, however it is written', () => {
    const id = 'sl_kO3h-Zx_81aaBBccDDeeFF'
    const report = {
      context: {
        $current_url: `https://x.test/s/${id}/items/item_1`,
        $referrer: `https://x.test/auth/sign-in?next=%2Fs%2F${id}`,
      },
      breadcrumbs: [{ data: { url: `https://x.test/s/${id}.data` } }],
      count: 3,
      at: null,
    }
    const clean = withoutShareIds(report)
    expect(JSON.stringify(clean)).not.toContain(id)
    expect(clean.context.$current_url).toBe(
      'https://x.test/s/sl_…/items/item_1'
    )
    expect(clean.count).toBe(3)
  })

  it('leaves other ids and words alone', () => {
    const report = {
      a: 'item_abcdefghijklmnop',
      b: 'asl_abcdefghijklmnopqrstuv',
      c: 'sl_ow',
    }
    expect(withoutShareIds(report)).toEqual(report)
  })
})
