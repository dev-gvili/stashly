import { useEffect, useId, useState } from 'react'
import { useFetcher, useNavigate } from 'react-router'
import { LoaderIcon } from '@/components/icons'
import { Button } from '@/ui/button'
import { Checkbox } from '@/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog'
import { Label } from '@/ui/label'

/**
 * Leaves something another person shared. What the leaver added stays with the
 * folder, so the dialog offers a copy of all of it first. The server copies,
 * then leaves: a copy that doesn't fit their storage leaves them in.
 *
 * @example
 * <LeaveItemDialog open={open} onOpenChange={setOpen} itemId={id} itemName={name} />
 */
export function LeaveItemDialog({
  open,
  onOpenChange,
  itemId,
  itemName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemId: string
  itemName: string
}) {
  const fetcher = useFetcher<{ success?: boolean; error?: string }>()
  const navigate = useNavigate()
  const [keepCopy, setKeepCopy] = useState(false)
  const copyId = useId()
  const pending = fetcher.state !== 'idle'
  const error = pending ? null : fetcher.data?.error

  useEffect(() => {
    if (fetcher.state !== 'idle' || !fetcher.data?.success) return
    onOpenChange(false)
    // A list keeps the rows it has when it reloads (`usePagination`), so the
    // page starts over without this one.
    navigate('.', { replace: true, state: { reset: true } })
  }, [fetcher.state, fetcher.data])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] border-input bg-card font-stashly">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">Leave {itemName}?</DialogTitle>
          <DialogDescription>
            You won’t be able to open it any more. Anything you added stays with its owner, who can
            invite you again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-3">
          <Checkbox
            id={copyId}
            checked={keepCopy}
            onCheckedChange={(checked) => setKeepCopy(checked === true)}
            disabled={pending}
          />
          <Label htmlFor={copyId} className="flex-col items-start gap-1 text-sm">
            Save a copy to my files first
            <span className="text-xs font-normal text-muted-foreground">
              It counts towards your storage.
            </span>
          </Label>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() =>
              fetcher.submit(
                { intent: 'leave_item', itemId, keepCopy },
                { method: 'POST', action: '/api/permissions' }
              )
            }
          >
            {pending && <LoaderIcon className="size-4 animate-spin" />}
            {keepCopy ? 'Save a copy and leave' : 'Leave'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
