import { afterEach, describe, expect, it, vi } from 'vitest'
import { loader } from '@/root'

/**
 * What the browser's error tracking is started with. The SDK can't tell a
 * preview from production by its address, so without the environment every
 * error on the preview was filed under production.
 */
const load = () =>
  loader({ request: new Request('http://localhost/') } as Parameters<
    typeof loader
  >[0])

describe('the Vinktar config the page gets', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('names the environment the server reports under', async () => {
    vi.stubEnv('VINKTAR_KEY', 'vnk_pk_test')
    vi.stubEnv('VINKTAR_RELEASE', 'abc123')
    vi.stubEnv('VINKTAR_ENVIRONMENT', 'staging')
    expect((await load()).vinktar).toEqual({
      key: 'vnk_pk_test',
      release: 'abc123',
      environment: 'staging',
    })
  })

  it('leaves an empty setting to the SDK, as .env.example ships it', async () => {
    vi.stubEnv('VINKTAR_ENVIRONMENT', '')
    expect((await load()).vinktar.environment).toBeUndefined()
  })
})
