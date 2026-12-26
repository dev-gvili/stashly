/**
 * Makes the browser save a response as `name`: a plain ASCII name, then the
 * real one percent-encoded (RFC 6266), since a header can't carry Hebrew.
 *
 * @example
 * attachment('דוח.pdf') // → `attachment; filename="___.pdf"; filename*=UTF-8''%D7%93…`
 */
export function attachment(name: string): string {
  const ascii = name.replace(/[^ -~]|["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}
