import React, { useEffect, useId, useState } from 'react'
import { useFetcher } from 'react-router'
import { Button } from '@/ui/button'
import { Input } from '@/ui/input'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/ui/dialog'
import { useWentThrough } from '@/hooks/useRefusal'
import { refusalText } from '@/utils/refusal'

interface RenameDialogProps {
  /** The element that opens the dialog (e.g. a DropdownMenuItem). Rendered as DialogTrigger asChild. */
  children?: React.ReactNode
  /** Controlled mode, for a dialog that outlives the menu it is opened from. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Pre-filled name shown in the input. */
  defaultName: string
  /** Value of the `intent` form field sent to the action. */
  intent: string
  /** Route action URL. Defaults to current route. */
  action?: string
  /** Any extra key/value pairs merged into the submitted form data. */
  extraData?: Record<string, string>
  /** Dialog heading. Defaults to "Rename". */
  title?: string
}

export function RenameDialog({
  children,
  defaultName,
  intent,
  action,
  extraData,
  title = 'Rename',
  open: openProp,
  onOpenChange,
}: RenameDialogProps) {
  const formId = useId()
  const [innerOpen, setInnerOpen] = useState(false)
  const open = openProp ?? innerOpen
  const setOpen = onOpenChange ?? setInnerOpen
  // A fetcher, not a navigation: a refused one replaced the page with an empty one.
  const fetcher = useFetcher<{ success?: boolean; error?: string }>()
  const pending = fetcher.state !== 'idle'
  const refused = pending ? null : refusalText(fetcher.data)
  useWentThrough(fetcher, () => setOpen(false))
  // The last time's answer isn't about this one.
  useEffect(() => {
    if (open) fetcher.reset()
  }, [open])

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <fetcher.Form action={action} id={formId} method="POST" className="grid gap-2">
          <input type="hidden" name="intent" value={intent} />
          <Input autoFocus name="newName" aria-label="Name" defaultValue={defaultName} />
          {extraData
            ? Object.keys(extraData).map((key) => (
                <input key={key} type="hidden" name={key} value={extraData[key]} />
              ))
            : null}
          {refused && (
            <p role="alert" className="text-sm text-destructive">
              {refused}
            </p>
          )}
        </fetcher.Form>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button variant="default" size="sm" form={formId} type="submit" disabled={pending}>
            Rename
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
