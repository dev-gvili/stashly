import { InfoIcon } from '@/components/icons'
import { Button } from '@/ui/button'

/**
 * Shown when the account is missing a field uploads need. The server runs an
 * unfinished account setup again on a later request, so a reload can fix it.
 */
export function UploadsOffNotice() {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-md border border-input bg-card px-4 py-2 font-stashly text-sm"
    >
      <InfoIcon className="size-5 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 text-muted-foreground">
        Uploads are off because part of your account didn&apos;t load. Wait a
        minute, then reload.
      </p>
      <Button variant="ghost" size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  )
}
