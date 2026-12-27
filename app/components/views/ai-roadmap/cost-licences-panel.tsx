import {
  COST_COMPARISON_ROWS,
  LICENCE_POLICY,
  type LicencePolicyEntry,
} from '@/ai/roadmap/features'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/table'
import { cn } from '@/utils/styles'
import { PANEL, SectionHeading } from './roadmap-parts'

const usd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2 })}`

const STATUS: Record<
  LicencePolicyEntry['status'],
  { label: string; tone: string }
> = {
  approved: { label: 'Approved', tone: 'text-success-foreground' },
  verify: { label: 'Verify card', tone: 'text-warning-foreground' },
  blocked: { label: 'Blocked (NC)', tone: 'text-destructive' },
}

/** Cloud list prices against local inference, and the licence policy every model is held to. */
export function CostLicencesPanel() {
  const cloudTotal = COST_COMPARISON_ROWS.reduce(
    (sum, row) => sum + row.cloudCostUsd,
    0
  )

  return (
    <div className="flex flex-col gap-6">
      <section className={PANEL}>
        <SectionHeading
          title="Local vs. cloud inference cost"
          description="A 100k-file reference library: 200k PDF pages, 40k images, 2,000 hours of audio and video, 500M tokens, 10M translated characters."
        >
          <div className="font-stashly text-right">
            <div className="text-xs text-muted-foreground">
              One pass at cloud list prices
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {usd(cloudTotal)} vs. $0 inference
            </div>
          </div>
        </SectionHeading>
        <Table className="font-stashly">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">Workload</TableHead>
              <TableHead>Volume</TableHead>
              <TableHead>Cloud API price</TableHead>
              <TableHead className="text-right">Cloud cost</TableHead>
              <TableHead className="px-4 text-right">Stashly local</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {COST_COMPARISON_ROWS.map((row) => (
              <TableRow key={row.workload}>
                <TableCell className="px-4 font-medium">
                  {row.workload}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground tabular-nums">
                  {row.volume}
                </TableCell>
                <TableCell className="text-xs whitespace-normal text-muted-foreground">
                  {row.cloudApi}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {usd(row.cloudCostUsd)}
                </TableCell>
                <TableCell className="px-4 text-right text-xs font-medium text-success-foreground">
                  {row.stashlyLocal}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t border-input px-4 py-3 text-xs text-muted-foreground">
          The host pays only for derived storage (about 0.5 GB of 256-d One
          Space vectors, 12.8 MB per 100k Sentinel int8 shards, 3 GB of depth
          maps). Model weights come from the Hugging Face CDN, at no egress cost
          to the host.
        </p>
      </section>

      <section className={PANEL}>
        <SectionHeading
          title="Open-weights licence policy"
          description="A commercial OSS release needs Apache-2.0, MIT or CC BY 4.0 (with attribution). Non-commercial models stay out, however popular."
        />
        <Table className="font-stashly">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">Model / pack</TableHead>
              <TableHead>Licence</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Features</TableHead>
              <TableHead className="px-4">Note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {LICENCE_POLICY.map((item) => (
              <TableRow key={item.model}>
                <TableCell className="px-4 text-xs whitespace-normal">
                  {item.model}
                </TableCell>
                <TableCell className="text-xs">{item.licence}</TableCell>
                <TableCell
                  className={cn(
                    'text-xs font-medium',
                    STATUS[item.status].tone
                  )}
                >
                  {STATUS[item.status].label}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {item.usedIn}
                </TableCell>
                <TableCell className="min-w-64 px-4 text-xs whitespace-normal text-muted-foreground">
                  {item.note}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}
