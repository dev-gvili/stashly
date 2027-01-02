// A fresh user with a huge quota, signed in, and one empty folder. Prints JSON.
import crypto from 'node:crypto'
import path from 'node:path'
const { PrismaClient } = await import(path.resolve('app/prisma/client'))
const { PrismaPg } = await import('@prisma/adapter-pg')
const p = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const plan = await p.storagePlan.findFirstOrThrow()
const n = process.argv[2]!
const id = (kind: string) => `${kind}_${(n + 'x'.repeat(22)).slice(0, 22)}`
const user = { id: id('usr'), driveId: id('drv'), rootId: id('item'), folderId: id('item').replace(/x$/, 'f') }
await p.user.create({ data: { id: user.id, name: 'Bench', email: `bench${n}@example.com`, emailVerified: true, bucket: `bench-${n}`, storagePlanId: plan.id, subscriptionId: id('sub'), driveId: user.driveId, rootId: user.rootId } })
await p.drive.create({ data: { id: user.driveId, ownerId: user.id } })
await p.quota.create({ data: { id: id('qot'), driveId: user.driveId, total: BigInt(1e15), used: 0n, deleted: 0n } })
await p.item.create({ data: { id: user.rootId, name: 'Root', type: 'folder', ownerId: user.id, driveId: user.driveId, folder: { create: { id: id('fld') } } } })
await p.item.create({ data: { id: user.folderId, name: 'Drop here', type: 'folder', ownerId: user.id, driveId: user.driveId, parentId: user.rootId, folder: { create: { id: id('fld').replace(/x$/, 'f') } } } })
const token = crypto.randomUUID()
await p.session.create({ data: { id: id('ses'), token, userId: user.id, expiresAt: new Date(Date.now() + 864e5), createdAt: new Date(), updatedAt: new Date() } })
const signature = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64')
console.log(JSON.stringify({ ...user, cookie: `${token}.${signature}` }))
await p.$disconnect()
