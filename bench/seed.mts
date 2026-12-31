import { PrismaClient } from '../app/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import crypto from 'node:crypto'; import { writeFileSync } from 'node:fs'
const p=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL!})})
const plan=await p.storagePlan.findFirst()
const [{id:planId}]=plan?[plan]:await p.$queryRawUnsafe<any[]>(`select id from "StoragePlan" limit 1`)
const n=process.argv[2]!, id=(k:string)=>`${k}_bench${n}${'x'.repeat(16)}`
const userId=id('usr'),driveId=id('drv'),rootId=id('item')
await p.user.create({data:{id:userId,name:'Bench',email:`bench${n}@example.com`,emailVerified:true,bucket:`bench-${n}`,storagePlanId:planId,subscriptionId:id('sub'),driveId,rootId} as any})
await p.drive.create({data:{id:driveId,ownerId:userId}})
await p.quota.create({data:{id:id('quota'),driveId,total:BigInt(1e15),used:0n,deleted:0n}})
await p.item.create({data:{id:rootId,name:'Root',type:'folder',ownerId:userId,driveId,folder:{create:{id:id('fold')}}} as any})
const token=crypto.randomUUID()
await p.session.create({data:{id:id('ses'),token,userId,expiresAt:new Date(Date.now()+864e5),createdAt:new Date(),updatedAt:new Date()}})
const sig=crypto.createHmac('sha256',process.env.BETTER_AUTH_SECRET!).update(token).digest('base64')
writeFileSync(`user-${n}.json`,JSON.stringify({user:{id:userId,name:'Bench',email:`bench${n}@example.com`,bucket:`bench-${n}`,subscriptionId:id('sub'),storagePlanId:planId,driveId,rootId},cookie:`better-auth.session_token=${token+'.'+sig}`}))
await p.$disconnect()
