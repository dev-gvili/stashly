import { ActivityFeed } from '@/components/core-components/activity-feed'
import { AiActions } from '@/components/core-components/ai-actions'
import { AiCaption } from '@/components/core-components/ai-caption'
import {
  ActivityFillIcon,
  AudioFillIcon,
  CollectionFillIcon,
  DetailsFillIcon,
  HeartFillIcon,
  ImageFillIcon,
  TagFillIcon,
} from '@/components/icons'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  ScrollArea,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
} from '@/components/ui'
import type { StashItemPanel } from '@/types/stash.types'
import { toUserInitial } from '@/utils'
import {
  formatDuration,
  formatMediaDate,
  formatPageSize,
  formatSize,
} from '@/utils/formaters'
import { cn } from '@/utils/styles'
import { useState, type JSX } from 'react'
import { href, Link, useLocation, useNavigate, useParams } from 'react-router'

function SectionHead({ icon, label }: { icon?: JSX.Element; label: string }) {
  return (
    <div className="mb-4 inline-flex items-start gap-2">
      {icon}
      <h3 className="font-stashly text-xs font-medium text-sidebar-foreground/70">
        {label}
      </h3>
    </div>
  )
}

function Row({
  label,
  value,
  mono,
}: {
  label: string
  value: string | null | undefined
  mono?: boolean
}) {
  if (!value) return null
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 flex-wrap">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'min-w-0 truncate whitespace-pre-line text-right text-xs text-muted-foreground w-full',
          'font-stashly tabular-nums flex-1'
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function UserAvatar({
  name,
  image,
  role,
}: {
  name: string
  image: string | null
  role?: string
}) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar className="h-8 w-8 rounded-md">
        <AvatarImage src={image || ''} alt={name!} />
        <AvatarFallback className="rounded-sm font-sans">
          {toUserInitial(name!)}
        </AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1 truncate text-xs">{name}</span>
      {role && (
        <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground">
          {role}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detail blocks
// ---------------------------------------------------------------------------

function AudioDetails({ item }: { item: StashItemPanel }) {
  const a = item.audio
  return (
    <dl>
      <Row label="Kind" value={item.file?.mimeType} mono />
      <Row label="Size" value={formatSize('byte', 'unit', Number(item.size))} />
      {a?.duration != null && (
        <Row label="Duration" value={formatDuration(a.duration)} mono />
      )}
      {a?.bitrate != null && (
        <Row label="Bitrate" value={`${a.bitrate} kbps`} mono />
      )}
    </dl>
  )
}

function VideoDetails({ item }: { item: StashItemPanel }) {
  const v = item.video
  const resolution = v?.width && v?.height ? `${v.width} × ${v.height}` : null
  return (
    <dl className="space-y-1">
      <Row label="Kind" value={item.file?.mimeType || 'Video'} mono />
      <Row label="Size" value={formatSize('byte', 'unit', Number(item.size))} />
      {v?.duration != null && (
        <Row label="Duration" value={formatDuration(v.duration)} mono />
      )}
      <Row label="Resolution" value={resolution} mono />
      {v?.frameRate != null && (
        <Row label="Frame rate" value={`${Math.round(v.frameRate)} fps`} mono />
      )}
      <Row label="Codec" value={v?.codec} mono />
      <Row label="Container" value={v?.container} mono />
      {v?.bitrate != null && (
        <Row
          label="Bitrate"
          value={`${Math.round(v.bitrate / 1000)} kbps`}
          mono
        />
      )}
    </dl>
  )
}

function ImageDetails({ item }: { item: StashItemPanel }) {
  const img = item.image
  const dims = img?.width && img?.height ? `${img.width} × ${img.height}` : null
  const dpi =
    img?.horizontalResolution && img?.verticalResolution
      ? img.horizontalResolution === img.verticalResolution
        ? `${img.horizontalResolution} DPI`
        : `${img.horizontalResolution} × ${img.verticalResolution} DPI`
      : null
  const depth = img?.bitDepth != null ? `${img.bitDepth}-bit` : null
  return (
    <dl className="space-y-1">
      <Row label="Kind" value={item.file?.mimeType || 'Image'} mono />
      <Row label="Size" value={formatSize('byte', 'unit', Number(item.size))} />
      <Row label="Dimensions" value={dims} mono />
      <Row label="Resolution" value={dpi} mono />
      <Row label="Bit depth" value={depth} mono />
    </dl>
  )
}

function CameraInfo({ image }: { image: StashItemPanel['image'] }) {
  if (!image) return null
  const camera =
    image.cameraMake || image.cameraModel
      ? [image.cameraMake, image.cameraModel].filter(Boolean).join(' ')
      : null
  const aperture = image.fNumber != null ? `f/${image.fNumber}` : null
  const iso = image.iso != null ? `ISO ${image.iso}` : null
  const shutter =
    image.exposureTime != null
      ? image.exposureTime < 1
        ? `1/${Math.round(1 / image.exposureTime)}s`
        : `${image.exposureTime}s`
      : null
  const focal = image.focalLength != null ? `${image.focalLength}mm` : null
  const taken = image.takenDateTime
    ? formatMediaDate(image.takenDateTime)
    : null
  const gps =
    image.latitude != null && image.longitude != null
      ? `${image.latitude.toFixed(5)}, ${image.longitude.toFixed(5)}`
      : null

  if (!camera && !aperture && !iso && !shutter && !focal && !taken && !gps)
    return null

  return (
    <section className="py-4">
      <SectionHead icon={<ImageFillIcon className="size-4" />} label="Camera" />
      <dl className="space-y-1">
        <Row label="Camera" value={camera} />
        <Row label="Aperture" value={aperture} mono />
        <Row label="ISO" value={iso} mono />
        <Row label="Shutter" value={shutter} mono />
        <Row label="Focal length" value={focal} mono />
        <Row label="Taken" value={taken} mono />
        <Row label="GPS" value={gps} mono />
      </dl>
    </section>
  )
}

function PdfDetails({ item }: { item: StashItemPanel }) {
  const p = item.pdf
  return (
    <dl className="space-y-1">
      <Row label="Kind" value={item.file?.mimeType} mono />
      <Row label="Size" value={formatSize('byte', 'unit', Number(item.size))} />
      {p?.pageCount != null && (
        <Row label="Pages" value={String(p.pageCount)} mono />
      )}
      <Row
        label="Page size"
        value={formatPageSize(p?.pageWidth, p?.pageHeight)}
      />
      <Row label="Title" value={p?.title} />
      <Row label="Author" value={p?.author} />
      <Row label="Producer" value={p?.producer} />
    </dl>
  )
}

function DocumentInfo({ pdf }: { pdf: StashItemPanel['pdf'] }) {
  if (!pdf) return null
  const rows = [
    pdf.subject,
    pdf.creator,
    pdf.language,
    pdf.pdfVersion,
    pdf.docCreatedAt,
    pdf.docModifiedAt,
    pdf.hasFormFields,
    pdf.hasSignatures,
  ]
  if (!rows.some((v) => v != null && v !== false && v !== '')) return null
  return (
    <section>
      <SectionHead label="Document" />
      <dl className="space-y-1">
        <Row label="Subject" value={pdf.subject} />
        <Row label="Created with" value={pdf.creator} />
        <Row label="Language" value={pdf.language} mono />
        {pdf.pdfVersion && (
          <Row label="PDF version" value={pdf.pdfVersion} mono />
        )}
        {pdf.docCreatedAt && (
          <Row
            label="Doc created"
            value={formatMediaDate(pdf.docCreatedAt)}
            mono
          />
        )}
        {pdf.docModifiedAt && (
          <Row
            label="Doc modified"
            value={formatMediaDate(pdf.docModifiedAt)}
            mono
          />
        )}
        {pdf.hasFormFields && <Row label="Form fields" value="Yes" />}
        {pdf.hasSignatures && <Row label="Signed" value="Yes" />}
      </dl>
    </section>
  )
}

function MarkdownDetails({ item }: { item: StashItemPanel }) {
  const m = item.markdown
  return (
    <dl>
      <Row label="Kind" value={item.file?.mimeType || 'Markdown'} mono />
      <Row label="Size" value={formatSize('byte', 'unit', Number(item.size))} />
      {m?.wordCount != null && (
        <Row label="Words" value={m.wordCount.toLocaleString()} mono />
      )}
      {m?.readingTime != null && m.readingTime > 0 && (
        <Row label="Reading time" value={`${m.readingTime} min`} mono />
      )}
      {m?.headingCount != null && (
        <Row label="Headings" value={String(m.headingCount)} mono />
      )}
      <Row label="Title" value={m?.title} />
      <Row label="Author" value={m?.author} />
    </dl>
  )
}

function MarkdownInfo({ md }: { md: StashItemPanel['markdown'] }) {
  if (!md) return null
  const rows = [
    md.description,
    md.tags,
    md.linkCount,
    md.imageCount,
    md.codeBlockCount,
    md.taskCount,
    md.docCreatedAt,
    md.docModifiedAt,
  ]
  if (!rows.some((v) => v != null && v !== '' && v !== 0)) return null
  return (
    <section className="py-4">
      <SectionHead label="Content" />
      <dl className="space-y-1">
        {/* <Row label="Description" value={md.description} /> */}
        {md.linkCount != null && md.linkCount > 0 && (
          <Row label="Links" value={String(md.linkCount)} mono />
        )}
        {md.imageCount != null && md.imageCount > 0 && (
          <Row label="Images" value={String(md.imageCount)} mono />
        )}
        {md.codeBlockCount != null && md.codeBlockCount > 0 && (
          <Row label="Code blocks" value={String(md.codeBlockCount)} mono />
        )}
        {md.taskCount != null && md.taskCount > 0 && (
          <Row label="Tasks" value={String(md.taskCount)} mono />
        )}
        {md.docCreatedAt && (
          <Row
            label="Doc created"
            value={formatMediaDate(md.docCreatedAt)}
            mono
          />
        )}
        {md.docModifiedAt && (
          <Row
            label="Doc modified"
            value={formatMediaDate(md.docModifiedAt)}
            mono
          />
        )}
      </dl>
    </section>
  )
}

function TrackDetails({ audio }: { audio: StashItemPanel['audio'] }) {
  if (!audio) return null
  const { artist, album, albumArtist, track, trackCount } = audio
  const trackStr =
    track != null
      ? trackCount != null
        ? `${track} of ${trackCount}`
        : String(track)
      : null
  if (!artist && !album && !trackStr) return null
  return (
    <section>
      <SectionHead icon={<AudioFillIcon className="size-4" />} label="Track" />
      <dl className="space-y-1">
        <Row label="Artist" value={artist} />
        <Row label="Album" value={album} />
        {albumArtist && albumArtist !== artist && (
          <Row label="Album artist" value={albumArtist} />
        )}
        <Row label="Track" value={trackStr} mono />
      </dl>
    </section>
  )
}

function Timeline({ item }: { item: StashItemPanel }) {
  return <ActivityFeed activities={item.activities} />
}

function ItemDates({ item }: { item: StashItemPanel }) {
  return (
    <dl className="space-y-1">
      <Row label="Added" value={formatMediaDate(item.createdAt)} mono />
      {item.updatedAt && (
        <Row label="Modified" value={formatMediaDate(item.updatedAt)} mono />
      )}
      {item.openedAt && (
        <Row label="Last opened" value={formatMediaDate(item.openedAt)} mono />
      )}
    </dl>
  )
}

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', write: 'Can edit', read: 'Can view' }

function Sharing({ item }: { item: StashItemPanel }) {
  return (
    <div className="space-y-2">
      {item.people.map((u) => (
        <UserAvatar key={u.id} name={u.name} image={u.image} role={ROLE_LABEL[u.role] ?? u.role} />
      ))}
    </div>
  )
}

function Collections({ item }: { item: StashItemPanel }) {
  const { me } = useParams()
  let location = useLocation()
  if (!me) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {item.collections.map((collection) => (
        <Badge
          key={collection.id}
          asChild
        >
          <Link
            to={`${href('/:me/stash/collections/:collectionId', {
              me,
              collectionId: collection.id,
            })}${location.search}`}
            className="inline-flex items-center gap-2"
          >
            <CollectionFillIcon />
            {collection.name}
          </Link>
        </Badge>
      ))}
    </div>
  )
}

function Tags({ value }: { value: string | string[] | null | undefined }) {
  const tags = Array.isArray(value)
    ? value.map((t) => t.trim()).sort((a, b) => a.localeCompare(b))
    : value?.includes(',')
      ? value
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b))
      : []
  return (
    <div className="flex flex-wrap gap-1 items-stretch justify-start w-full">
      {tags.map((tag) => (
        <Badge
          key={tag}
        >
          <TagFillIcon className="rotate-90" />
          {tag}
        </Badge>
      ))}
    </div>
  )
}

function FavoriteCount({ item }: { item: StashItemPanel }) {
  const count = item.favorites.length
  if (!count) return null
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <HeartFillIcon className="text-destructive size-4" />
      <span>
        Favorited by{' '}
        <span className="font-medium text-foreground">
          {item.favorites
            .slice(0, 2)
            .map((f) => f.favoritedBy.name)
            .join(', ')}
          {count > 2 ? ` +${count - 2} more` : ''}
        </span>
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ItemPanel — exported main component
// ---------------------------------------------------------------------------

export function ItemPanel({
  item,
  className,
}: {
  item: StashItemPanel
  className?: string
}) {
  let navigate = useNavigate()
  const isPdf = !!item.pdf || item.file?.mimeType === 'application/pdf'
  const isMarkdown =
    !!item.markdown || /\.(md|markdown|mdown|mkd)$/i.test(item.name)
  const isVideo = item.category === 'video'
  const isImage = item.category === 'image'
  // A caption generated on demand: shown here without reloading the page.
  const [generated, setGenerated] = useState<{ itemId: string; text: string } | null>(null)
  const generatedText = generated?.itemId === item.id ? generated.text : null
  const description = item.description || generatedText
  const displayTitle =
    // A song's title is its name. A PDF's or a Markdown file's is only what is
    // written inside it ("about:blank"), and has a row of its own below.
    item.audio?.title ??
    item.name.replace(/\.[^.]+$/, '')
  return (
    <Sidebar
      side="right"
      id="item_panel"
      collapsible="offcanvas"
      variant="floating"
      width="18rem"
      className="p-0 h-[calc(100vh-4rem)] right-2 z-50"
    >
      <Tabs
        defaultValue="details"
        className="flex min-h-0 flex-1 flex-col gap-0 bg-sidebar dark:bg-card/50 border-none!"
      >
        <TabsList className="flex items-center bg-transparent rounded-none px-2 pt-2 pb-0 border-none!">
          {/* The tooltip triggers on a span (asChild): its default trigger is a
              <button>, nested inside the tab's <button> (a hydration error).
              Not on the tab itself, whose data-state="active" the tooltip's
              data-state would overwrite, and not on the svg, which the tab
              gives pointer-events: none. */}
          <TabsTrigger
            value="details"
            aria-label="Details"
            className="bg-transparent border-none! data-[state=active]:text-primary! data-[state=active]:bg-transparent text-muted-foreground/50! hover:text-muted-foreground/80! transition-colors duration-200 ease-in-out"
          >
            <Tooltip content="Details" side="top" align="center" asChild>
              <span className="inline-flex">
                <DetailsFillIcon className="size-5" />
              </span>
            </Tooltip>
          </TabsTrigger>
          <TabsTrigger
            value="activity"
            aria-label="Activity"
            className="bg-transparent border-none! data-[state=active]:text-primary! data-[state=active]:bg-transparent text-muted-foreground/50! hover:text-muted-foreground/80! transition-colors duration-200 ease-in-out"
          >
            <Tooltip content="Activity" side="top" align="center" asChild>
              <span className="inline-flex">
                <ActivityFillIcon className="size-5" />
              </span>
            </Tooltip>
          </TabsTrigger>
        </TabsList>
        {/* Header */}
        <SidebarHeader className="flex flex-col items-start p-4">
          <h2 className="max-w-full wrap-break-word text-sm font-semibold leading-snug text-foreground">
            {displayTitle}
          </h2>
          {(item.audio?.artist ||
            item.pdf?.author ||
            item.markdown?.author) && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {item.audio?.artist ?? item.pdf?.author ?? item.markdown?.author}
            </p>
          )}
          {/* An image's caption has its own card in the Details tab */}
          {(isImage ? null : description || item.markdown?.description) && (
            <article className="font-stashly text-xs font-normal text-muted-foreground! text-balance">
              {description || item.markdown?.description}
            </article>
          )}
        </SidebarHeader>

        <SidebarContent className="border-none!">
          {/* Details tab — everything that isn't the activity feed */}
          <ScrollArea className="h-full">
            <TabsContent value="details" className="min-h-0 px-4">
              {/* The image's caption, once it has one */}
              {isImage && description && (
                <section>
                  <AiCaption text={description} />
                </section>
              )}

              {/* On-demand AI buttons: Caption and Depth map for an image (Caption
                  only while it has no description), Listen for a document,
                  Index sounds for audio and video. */}
              {/* Each saves what it makes to the file, so not for someone who
                  can only view it. */}
              {item.role !== 'read' && (
                <section>
                  <AiActions
                    item={item}
                    hasDescription={Boolean(description)}
                    onGenerated={(text) => setGenerated({ itemId: item.id, text })}
                  />
                </section>
              )}

              {/* Details */}
              <section className="py-4">
                {isPdf ? (
                  <PdfDetails item={item} />
                ) : isMarkdown ? (
                  <MarkdownDetails item={item} />
                ) : isVideo ? (
                  <VideoDetails item={item} />
                ) : isImage ? (
                  <ImageDetails item={item} />
                ) : (
                  <AudioDetails item={item} />
                )}
              </section>

              {/* Camera / EXIF info */}
              <CameraInfo image={item.image ?? null} />

              {/* Track info */}
              <TrackDetails audio={item.audio} />

              {/* PDF document info */}
              <DocumentInfo pdf={item.pdf ?? null} />

              {/* Markdown content info */}
              <MarkdownInfo md={item.markdown ?? null} />

              {/* Timeline */}
              <section className="py-4">
                <SectionHead label="Timeline" />
                <ItemDates item={item} />
              </section>

              {/* Collections */}
              {item.collections.length > 0 && (
                <section className="py-4">
                  <SectionHead label="Collections" />
                  <Collections item={item} />
                </section>
              )}

              {/* Tags */}
              <section className="py-4">
                <SectionHead label="Tags" />
                <Tags value={item.markdown?.tags} />
              </section>

              {/* Sharing */}
              {item.people.length > 1 && (
                <section className="py-4">
                  <SectionHead label="Shares" />
                  <Sharing item={item} />
                </section>
              )}
            </TabsContent>

            {/* Activity tab — the activity feed */}
            <TabsContent value="activity" className="min-h-0 px-4">
              <Timeline item={item} />
            </TabsContent>
          </ScrollArea>
        </SidebarContent>

      </Tabs>
    </Sidebar>
  )
}
