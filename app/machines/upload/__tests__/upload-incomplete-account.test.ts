import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { uploadMachine } from '../upload.machine'
import { missingAccountFields } from '@/utils/account-setup'

/**
 * The upload manager is mounted on every page. An error thrown in one of its
 * actions stops the actor, and every component reading it throws in turn, so
 * an account with one field missing took the whole app down.
 */
const user = {
  id: 'usr_test',
  createdAt: new Date(),
  updatedAt: new Date(),
  email: 'incomplete@test.local',
  emailVerified: true,
  name: 'Incomplete account',
  bucket: 'stashly-test',
  subscriptionId: 'sub_test',
  storagePlanId: 'plan_test',
  driveId: 'drv_test',
  rootId: 'item_root',
}
const required = ['bucket', 'subscriptionId', 'storagePlanId', 'driveId', 'rootId'] as const

function configured(account: object) {
  const actor = createActor(uploadMachine)
  // Without an error observer a stopped actor rethrows outside the test.
  actor.subscribe({ error: () => {} })
  actor.start()
  actor.send({ type: 'upload.config', config: { user: account as typeof user } })
  return actor
}

describe('an account with a missing field', () => {
  it.each(required)('keeps the upload manager running without %s', (field) => {
    const actor = configured({ ...user, [field]: null })
    expect(actor.getSnapshot().status).toBe('active')
    // Uploads stay off: nothing starts without a configured user.
    expect(actor.getSnapshot().context.config.user).toBeUndefined()

    actor.send({ type: 'upload.config', config: { user } })
    expect(actor.getSnapshot().context.config.user.id).toBe('usr_test')
    actor.stop()
  })

  it.each(required)('names %s as missing', (field) => {
    expect(missingAccountFields({ ...user, [field]: null })).toEqual([field])
  })

  it('names nothing for a complete account', () => {
    expect(missingAccountFields(user)).toEqual([])
  })
})
