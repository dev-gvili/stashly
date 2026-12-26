import { useEffect } from 'react'
import { href, useFetcher, useParams } from 'react-router'

export type CollectionOption = { id: string; name: string }

/**
 * The user's collections, for an "Add to collection" menu. They are the
 * collections page's own loader data, fetched when the menu first opens, so
 * no route exists just for them.
 *
 * @param open - Whether the menu is open.
 *
 * @example
 * const [open, setOpen] = useState(false)
 * const { collections, loading } = useCollectionOptions(open)
 */
export function useCollectionOptions(open: boolean) {
  const { me } = useParams()
  const fetcher = useFetcher<{ collections: CollectionOption[] }>()

  useEffect(() => {
    if (open && me && fetcher.state === 'idle' && !fetcher.data) {
      fetcher.load(href('/:me/stash/collections', { me }))
    }
  }, [open, me, fetcher])

  return { collections: fetcher.data?.collections ?? [], loading: !fetcher.data }
}
