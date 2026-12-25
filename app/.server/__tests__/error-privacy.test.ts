import { describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import { withoutValues, withoutValuesInReport } from '@/services/error-privacy'

/** What Prisma itself throws, from the real database: its text quotes the values it was given. */
const thrown = async (query: () => Promise<unknown>): Promise<Error> => {
  try {
    await query()
  } catch (error) {
    return error as Error
  }
  throw new Error('the query was expected to fail')
}
const badArgument = () =>
  thrown(() =>
    prisma.item.findFirst({
      where: { name: { bogus: 'tax-return.pdf' } as never },
    })
  )
const badValue = () =>
  thrown(() => prisma.$queryRaw`select 'tax-return.pdf'::uuid`)
const missingParent = () =>
  thrown(
    () =>
      prisma.$executeRaw`insert into "Favorite" (id, "favoritedById", "itemId", "updatedAt") values ('fav_x', 'tax-return', 'tax-return', now())`
  )

describe('withoutValues', () => {
  it('keeps what failed and why, and drops the values Prisma quotes', async () => {
    const argument = await badArgument()
    expect(argument.message).toContain('tax-return.pdf')
    expect(withoutValues(argument).message).toBe(
      'Invalid `prisma.item.findFirst()` invocation: Unknown argument `bogus`. Available options are listed in green.'
    )
    const value = await badValue()
    expect(value.message).toContain('tax-return.pdf')
    expect(withoutValues(value).message).toContain(
      'Code: `22P02`. Message: `invalid input syntax for type uuid: "…"`'
    )
  })

  it('cleans the stack, which starts with the message, and keeps its lines of code', async () => {
    const { stack } = withoutValues(await badArgument())
    expect(stack).not.toContain('tax-return')
    expect(stack).toMatch(/^PrismaClientValidationError: Invalid .*\n\s+at /)
  })

  it('keeps the name of the rule the database refused by', async () => {
    const message = withoutValues(await missingParent()).message
    expect(message).toMatch(/constraint "?Favorite_\w+_fkey|foreign key/i)
    expect(message).not.toContain('tax-return')
  })

  it("leaves other errors' text alone", () => {
    const error = new Error('no plan named "free"')
    expect(withoutValues(error)).toEqual({
      name: 'Error',
      message: error.message,
      stack: error.stack,
    })
  })
})

describe('withoutValuesInReport', () => {
  it('cleans each error in a report, whichever way it was captured', async () => {
    const { name, message, stack } = await badArgument()
    const report = withoutValuesInReport({
      exceptions: [{ type: name, value: message, stack: [], stack_raw: stack }],
    })
    expect(JSON.stringify(report)).not.toContain('tax-return')
    expect(JSON.stringify(report)).toContain('Unknown argument')
  })
})
