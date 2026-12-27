import { useCallback, useMemo } from 'react'
import { useFetcher, useFetchers, useSubmit } from 'react-router'

const ACTION = '/api/collections'

type CollectionRef = { id: string; name: string }

/** Stands for the id of a collection that isn't made yet. */
const NEW = 'new'

/** A window waits for its own answer, so its writes don't share the menu's. */
type ReplyOf = 'menu' | 'rename' | 'add'
const replyKey = (collectionId: string, of: ReplyOf) => `collection:${collectionId}:${of}`

/**
 * Collection writes, one function per intent. Submits go through
 * `useSubmit({ navigate: false })` rather than a component-owned fetcher: a
 * card that trashes itself unmounts, and its fetcher would die with it. The
 * answer is read with `useCollectionReply`.
 *
 * @example
 * const { removeItems } = useCollectionMutations()
 * removeItems(collection, ['itm_1', 'itm_2'])
 */
export function useCollectionMutations() {
  const submit = useSubmit()

  const send = useCallback(
    (fields: Record<string, string>, collectionId: string, of: ReplyOf) =>
      submit(fields, {
        fetcherKey: replyKey(collectionId, of),
        method: 'post',
        action: ACTION,
        navigate: false,
        preventScrollReset: true,
      }),
    [submit]
  )

  return useMemo(
    () => ({
      create(name: string) {
        send({ intent: 'create_collection', name }, NEW, 'rename')
      },
      rename(col: CollectionRef, newName: string) {
        send({ intent: 'rename_collection', collectionId: col.id, newName }, col.id, 'rename')
      },
      addItems(col: CollectionRef, itemIds: string[]) {
        send({
          intent: 'add_items_to_collection',
          collectionId: col.id,
          itemIds: itemIds.join(','),
        }, col.id, 'add')
      },
      removeItems(col: CollectionRef, itemIds: string[]) {
        send({
          intent: 'remove_items_from_collection',
          collectionId: col.id,
          itemIds: itemIds.join(','),
        }, col.id, 'menu')
      },
      empty(col: CollectionRef) {
        send({ intent: 'clear_collection', collectionId: col.id }, col.id, 'menu')
      },
      trash(col: CollectionRef) {
        send({ intent: 'trash_collection', collectionId: col.id }, col.id, 'menu')
      },
    }),
    [send]
  )
}

/**
 * The fetcher a collection's writes go through: its `data` is the last answer.
 *
 * @param of - `rename` (creating too) and `add` are the windows' own; `menu` is
 *   everything else.
 * @param collectionId - Leave out for the one being created.
 *
 * @example
 * const reply = useCollectionReply('menu', collection.id)
 * <RefusalNote anchor={anchor} {...useRefusal(reply.data)} />
 */
export function useCollectionReply(of: ReplyOf, collectionId = NEW) {
  return useFetcher<{ ok?: boolean; success?: boolean; error?: string }>({
    key: replyKey(collectionId, of),
  })
}

/**
 * Ids of items whose removal is in flight, read from every pending fetcher so
 * a grid can hide them at once (optimistic UI) without local state.
 */
export function usePendingRemovedIds(collectionId: string): Set<string> {
  const fetchers = useFetchers()
  return useMemo(() => {
    const ids = new Set<string>()
    for (const f of fetchers) {
      const data = f.formData
      if (!data || data.get('intent') !== 'remove_items_from_collection') continue
      if (data.get('collectionId') !== collectionId) continue
      for (const id of String(data.get('itemIds') ?? '').split(',')) {
        if (id) ids.add(id)
      }
    }
    return ids
  }, [fetchers, collectionId])
}
