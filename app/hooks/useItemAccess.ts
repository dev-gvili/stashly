import { useItemCard } from './useItemCard'
import { itemAccess, type ItemAccess } from '@/utils/item-access'

/**
 * What the signed-in user may do with the card's item, so its menu offers only
 * that. Inside an `ItemCard` only, like `useItemCard`.
 *
 * @example
 * const { canTrash } = useItemAccess()
 * return canTrash ? <ItemCard.Actions.Trash /> : null
 */
export function useItemAccess(): ItemAccess {
  const item = useItemCard()
  return itemAccess(item, item.user.id)
}
