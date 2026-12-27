import { useEffect, useState } from 'react'
import { href, useFetcher } from 'react-router'
import { Button } from '@/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog'
import { Input } from '@/ui/input'
import { Label } from '@/ui/label'
import { useWentThrough } from '@/hooks/useRefusal'
import { refusalText } from '@/utils/refusal'

export function NewFolderDialog({
  open,
  onOpenChange,
  folderId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folderId: string | undefined
}) {
  const fetcher = useFetcher<{ success: boolean; error?: string }>()
  const [name, setName] = useState('')
  const isSubmitting = fetcher.state !== 'idle'

  useEffect(() => {
    if (open) fetcher.reset()
    else setName('')
  }, [open])

  useWentThrough(fetcher, () => onOpenChange(false))
  const refused = isSubmitting ? null : refusalText(fetcher.data)

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    const parentId = folderId
    if (!parentId) return
    fetcher.submit(
      {
        intent: 'create_folder',
        name: trimmed,
        parentId,
      },
      { method: 'post', action: href('/api/items') }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>
              Create a new folder in the current location.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-4">
            <Label htmlFor="new-folder-name">Name</Label>
            <Input
              id="new-folder-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Untitled folder"
              disabled={isSubmitting}
            />
            {refused && (
              <p role="alert" className="text-sm text-destructive">
                {refused}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
