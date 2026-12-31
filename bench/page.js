// Runs before the app's own code: every stall, and what the page shows meanwhile.
;(() => {
  const M = (window.__M = { t0: 0, long: [], blame: [], frames: [], calls: {}, bad: 0, rowsMax: 0, cardsMax: 0, listedAt: null, loads: 0 })
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) M.long.push([Math.round(e.startTime), Math.round(e.duration)])
  }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver((l) => {
    for (const e of l.getEntries())
      M.blame.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0),
        e.scripts.map((x) => [x.invoker, x.sourceURL, x.sourceCharPosition, Math.round(x.duration), Math.round(x.forcedStyleAndLayoutDuration), x.sourceFunctionName])])
  }).observe({ type: 'long-animation-frame', buffered: true })
  let last = performance.now()
  const frame = (now) => {
    if (now - last > 50) M.frames.push([Math.round(now), Math.round(now - last)])
    last = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  setInterval(() => {
    M.rowsMax = Math.max(M.rowsMax, document.querySelectorAll('li[id^="media-file-"]').length)
    M.cardsMax = Math.max(M.cardsMax, document.querySelectorAll('[data-slot="item-card"]').length)
    const total = Number(document.querySelector('[role=progressbar][aria-label="Files uploaded"]')?.getAttribute('aria-valuemax') ?? 0)
    if (M.t0 && M.listedAt === null && total >= M.want) M.listedAt = performance.now()
  }, 250)
  const real = window.fetch.bind(window)
  window.fetch = async (u, i) => {
    const url = String(u?.url ?? u)
    let kind = null
    if (url.includes('/api/items') && i?.body instanceof FormData) kind = i.body.get('intent')
    else if (url.includes('/api/s3/upload')) kind = JSON.parse(i.body).action
    else if (url.includes('.data')) M.loads++
    const at = performance.now()
    const res = await real(u, i)
    if (kind) {
      ;(M.calls[kind] ??= []).push([Math.round(at), Math.round(performance.now() - at)])
      if (!res.ok) M.bad++
    }
    return res
  }
})()
