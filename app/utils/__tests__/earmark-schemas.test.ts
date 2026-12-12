import { describe, expect, it } from 'vitest'
import { itemsApiRouteInput, searchApiRouteInput } from '@/schemas/api.schemas'
import {
  EARMARK_MAX_MOMENTS_PER_SAVE,
  EARMARK_VECTOR_DIM,
} from '@/utils/earmark'
import { parseFormData } from '@/utils/parsers'

/**
 * Earmark's two requests through the routes' own parser, as the browser sends
 * them: multipart `FormData` (what `fetch` sends for a FormData body) and
 * url-encoded (a React Router form submission), whose parser turns "true" into
 * a boolean.
 */
const vector = Array.from({ length: EARMARK_VECTOR_DIM }, (_, i) =>
  i === 0 ? 1 : 0
)
const moments = [
  { tStart: 0, tEnd: 10, vector },
  { tStart: 10, tEnd: 12.5, vector },
]

function multipart(fields: Record<string, string>) {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) body.append(k, v)
  return new Request('http://localhost/api/items', { method: 'POST', body })
}

function urlencoded(fields: Record<string, string>) {
  return new Request('http://localhost/api/items', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  })
}

const encodings = [
  ['multipart', multipart],
  ['url-encoded', urlencoded],
] as const

describe('save_audio_moments', () => {
  const fields = (extra: Record<string, string> = {}) => ({
    intent: 'save_audio_moments',
    itemId: 'item_abc',
    moments: JSON.stringify(moments),
    ...extra,
  })

  it.each(encodings)(
    'reads the moments and replace from a %s body',
    async (_, make) => {
      const parsed = await parseFormData({
        request: make(fields({ replace: 'true' })),
        schema: itemsApiRouteInput,
      })
      expect(parsed).toEqual({
        intent: 'save_audio_moments',
        itemId: 'item_abc',
        moments,
        replace: true,
      })
    }
  )

  it.each(encodings)(
    'leaves replace off when a %s body has none',
    async (_, make) => {
      const parsed = await parseFormData({
        request: make(fields()),
        schema: itemsApiRouteInput,
      })
      expect(parsed).toMatchObject({ replace: false })
    }
  )

  it.each([
    [
      'a vector of the wrong width',
      JSON.stringify([{ tStart: 0, tEnd: 10, vector: [1, 2] }]),
    ],
    ['no moments', '[]'],
    [
      'more moments than one save takes',
      JSON.stringify(
        Array.from({ length: EARMARK_MAX_MOMENTS_PER_SAVE + 1 }, (_, i) => ({
          tStart: i,
          tEnd: i + 1,
          vector,
        }))
      ),
    ],
    ['text that is not JSON', 'rain'],
  ])('refuses %s with a 400', async (_, value) => {
    await expect(
      parseFormData({
        request: multipart(fields({ moments: value })),
        schema: itemsApiRouteInput,
      })
    ).rejects.toMatchObject({
      errorCode: 'INVALID_INPUT',
      status: 400,
    })
  })
})

describe('sound_search', () => {
  it.each(encodings)(
    'reads the vector and take from a %s body',
    async (_, make) => {
      const request = make({
        intent: 'sound_search',
        vector: JSON.stringify(vector),
        take: '5',
      })
      const parsed = await parseFormData({
        request,
        schema: searchApiRouteInput,
      })
      expect(parsed).toEqual({
        intent: 'sound_search',
        vector: JSON.stringify(vector),
        take: 5,
      })
    }
  )

  it('takes 20 files when take is not given', async () => {
    const parsed = await parseFormData({
      request: multipart({ intent: 'sound_search', vector: '[1]' }),
      schema: searchApiRouteInput,
    })
    expect(parsed).toMatchObject({ take: 20 })
  })
})
