/**
 * The two users `visual.spec.ts` signs in as. Their data is fixed (ids, names,
 * sizes, dates), and no other spec touches it, because the other specs upload
 * into and favorite things for the worker users, which would move every
 * screenshot of them.
 */
import type { PrismaClient } from '../../../app/prisma/client'

export const VISUAL = {
  userId: 'usr_e2e_visual_000000000000',
  email: 'e2e-visual@stashly.test',
  driveId: 'drv_e2e_visual_000000',
  rootId: 'root_e2e_visual_000000',
  quotaId: 'quo_e2e_visual_000000',
  folderId: 'item_e2e_vis_dir0000000000000',
  imageId: 'item_e2e_vis_im10000000000000',
  session: 'visual.json',
} as const

/** Owns nothing but a root folder: the empty states. */
export const VISUAL_EMPTY = {
  userId: 'usr_e2e_visempty_0000000000',
  email: 'e2e-visual-empty@stashly.test',
  driveId: 'drv_e2e_visempty_0000',
  rootId: 'root_e2e_visempty_0000',
  quotaId: 'quo_e2e_visempty_0000',
  session: 'visual-empty.json',
} as const

export const VISUAL_EMAILS = [VISUAL.email, VISUAL_EMPTY.email]

const FOLDERS = [
  { id: VISUAL.folderId, name: 'Design reviews' },
  { id: 'item_e2e_vis_dir1000000000000', name: 'Invoices' },
]

const MB = 1024 ** 2
/** Sizes that print as 2.4 MB, 1.1 MB, 800 KB and 5.3 MB, as the baselines show them. */
const FILES = [
  { id: VISUAL.imageId, name: 'Report cover.png', category: 'image', ext: 'png', mime: 'image/png', size: Math.round(2.4 * MB), width: 1600, height: 900 },
  { id: 'item_e2e_vis_im20000000000000', name: 'Report portrait.png', category: 'image', ext: 'png', mime: 'image/png', size: Math.round(1.1 * MB), width: 900, height: 1200 },
  { id: 'item_e2e_vis_im30000000000000', name: 'Report square.png', category: 'image', ext: 'png', mime: 'image/png', size: 800 * 1024, width: 1200, height: 1200 },
  { id: 'item_e2e_vis_doc0000000000000', name: 'Report 2025.pdf', category: 'document', ext: 'pdf', mime: 'application/pdf', size: Math.round(5.3 * MB) },
] as const

/**
 * Long enough ago that every page prints it as a date, never as "2h ago". Each
 * row gets its own minute: equal dates would leave listing order to Postgres.
 */
export const VISUAL_DATE = new Date('2025-01-15T09:00:00.000Z')
const minutesBefore = (n: number) => new Date(VISUAL_DATE.getTime() - n * 60_000)

async function seedUser(
  prisma: PrismaClient,
  who: typeof VISUAL | typeof VISUAL_EMPTY,
  name: string,
  freePlanId: string
) {
  await prisma.user.upsert({
    where: { email: who.email },
    create: {
      id: who.userId,
      name,
      email: who.email,
      emailVerified: true,
      storagePlanId: freePlanId,
      subscriptionId: `sub_${who.userId}`,
      driveId: who.driveId,
      rootId: who.rootId,
    },
    update: { name },
  })
  await prisma.drive.upsert({
    where: { id: who.driveId },
    create: { id: who.driveId, ownerId: who.userId },
    update: {},
  })
  await prisma.quota.upsert({
    where: { id: who.quotaId },
    create: { id: who.quotaId, driveId: who.driveId, total: BigInt(16106127360), used: BigInt(0), deleted: BigInt(0) },
    update: {},
  })
  await prisma.item.upsert({
    where: { id: who.rootId },
    create: { id: who.rootId, name: 'Root', type: 'folder', ownerId: who.userId, driveId: who.driveId },
    update: {},
  })
}

export async function seedVisualData(prisma: PrismaClient, freePlanId: string) {
  await seedUser(prisma, VISUAL, 'Visual Tester', freePlanId)
  await seedUser(prisma, VISUAL_EMPTY, 'Visual Empty', freePlanId)

  const base = {
    ownerId: VISUAL.userId,
    driveId: VISUAL.driveId,
    parentId: VISUAL.rootId,
  }
  const dated = (n: number) => ({ ...base, createdAt: minutesBefore(n), updatedAt: minutesBefore(n) })
  for (const [i, folder] of FOLDERS.entries()) {
    await prisma.item.upsert({
      where: { id: folder.id },
      create: { ...folder, type: 'folder', ...dated(i) },
      update: dated(i),
    })
  }
  for (const [i, file] of FILES.entries()) {
    const { id, name, category, size } = file
    await prisma.item.upsert({
      where: { id },
      create: { id, name, type: 'file', category, size, ...dated(10 + i) },
      update: { size, ...dated(10 + i) },
    })
    // No object behind it: the spec answers storage requests itself.
    await prisma.file.upsert({
      where: { itemId: id },
      create: { id: `file_${id}`, itemId: id, bucket: 'e2e-visual', key: `visual/${id}`, uploadPath: name, mimeType: file.mime, extension: file.ext },
      update: {},
    })
    if (!('width' in file)) continue
    await prisma.thumbnail.upsert({
      where: { itemId_view_size: { itemId: id, view: 'grid', size: 'medium' } },
      create: { id: `thumb_${id}`, itemId: id, view: 'grid', size: 'medium', stage: 2, bucket: 'e2e-visual', width: 512, height: 512 },
      update: { stage: 2 },
    })
    await prisma.image.upsert({
      where: { itemId: id },
      create: { id: `img_${id}`, itemId: id, width: file.width, height: file.height },
      update: {},
    })
  }
}

/**
 * Home lists what was opened, and opening a page stamps `openedAt` (and with it
 * `updatedAt`) with now: put every row back to its own date before each load.
 */
export async function resetVisualOpenedAt(prisma: PrismaClient) {
  await prisma.$executeRaw`UPDATE "Item" SET "openedAt" = "createdAt", "updatedAt" = "createdAt" WHERE "ownerId" = ${VISUAL.userId}`
}
