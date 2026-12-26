import { GenericEmptyState } from './generic-empty-state'
import { EmptyTrashVector } from '@/components/states/vectors/empty-vectors'
/**
 * Empty Trash, or an empty folder opened inside Trash (`inFolder`), which is
 * not the same thing: the Trash itself may hold plenty.
 */
export const TrashEmptyState = ({ inFolder = false }: { inFolder?: boolean }) => {
  return (
    <GenericEmptyState
      description={
        inFolder
          ? 'This trashed folder has nothing in it.'
          : 'Items moved to trash will appear here. They stay until you restore them or delete them for good.'
      }
      title={inFolder ? 'This folder is empty' : 'Trash is empty'}
      icon={<EmptyTrashVector />}
    />
  )
}
