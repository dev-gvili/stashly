import type { Prisma } from '@/prisma/client'
import { toSearchSchema } from '@/utils'
import { parseOrRespond } from '@/utils/api.errors'
import { buildItemFilters, itemFilterSchema } from '@/utils/filters/item.filters'
import { parseSearchParams } from '@/utils/parsers'

/**
 * A gallery request's URL filters, as the page loader and `/api/gallery` both
 * read them. A malformed value answers 400.
 */
export function parseGalleryParams(searchParams: URLSearchParams) {
  const params = parseOrRespond(
    () =>
      parseSearchParams({
        schema: toSearchSchema<
          typeof itemFilterSchema,
          Prisma.ItemOrderByWithRelationInput,
          Prisma.ItemInclude
        >({ schema: itemFilterSchema }),
        searchParams,
      }),
    'text'
  )
  return { params, filters: buildItemFilters(params) }
}
