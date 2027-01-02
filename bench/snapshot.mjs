// Says what holds a page's memory. Every object is given to the object through which the page
// reaches it first; look-alikes (10,000 files' records) are added up on one line.
import { readFileSync } from 'node:fs'

export function explain(file, { least = 0.015, depth = 16 } = {}) {
  const { snapshot, nodes, edges, strings } = JSON.parse(readFileSync(file, 'utf8'))
  const NF = snapshot.meta.node_fields, EF = snapshot.meta.edge_fields
  const [nType, nName, nSize, nEdges] = ['type', 'name', 'self_size', 'edge_count'].map((f) => NF.indexOf(f))
  const [eType, eName, eTo] = ['type', 'name_or_index', 'to_node'].map((f) => EF.indexOf(f))
  const nTypes = snapshot.meta.node_types[0], eTypes = snapshot.meta.edge_types[0]
  const W = NF.length, X = EF.length, N = nodes.length / W
  const firstEdge = new Uint32Array(N + 1)
  for (let i = 0; i < N; i++) firstEdge[i + 1] = firstEdge[i] + nodes[i * W + nEdges]
  const parent = new Int32Array(N).fill(-1), via = new Int32Array(N).fill(-1), order = new Int32Array(N)
  let tail = 1
  parent[0] = 0
  for (let head = 0; head < tail; head++) {
    const i = order[head]
    for (let e = firstEdge[i]; e < firstEdge[i + 1]; e++) {
      const type = eTypes[edges[e * X + eType]]
      if (type === 'weak' || type === 'shortcut') continue
      const to = edges[e * X + eTo] / W
      if (parent[to] !== -1) continue
      parent[to] = i
      via[to] = e
      order[tail++] = to
    }
  }
  const sum = new Float64Array(N)
  for (let k = tail - 1; k >= 0; k--) {
    const i = order[k]
    sum[i] += nodes[i * W + nSize]
    if (i) sum[parent[i]] += sum[i]
  }
  const kids = new Map()
  for (let k = 1; k < tail; k++) {
    const i = order[k]
    if (sum[i] < 200 && nodes[i * W + nSize] < 200) continue
    const p = parent[i]
    if (!kids.has(p)) kids.set(p, [])
    kids.get(p).push(i)
  }
  const label = (i) => {
    const e = via[i]
    const type = eTypes[edges[e * X + eType]]
    const raw = edges[e * X + eName]
    const edge = type === 'element' || type === 'hidden' ? '[]' : String(strings[raw]).replace(/\d+/g, '#').slice(0, 40)
    const kind = nTypes[nodes[i * W + nType]]
    const name = /string/.test(kind) ? '(text)' : `${kind === 'object' || kind === 'closure' ? '' : `${kind} `}${String(strings[nodes[i * W + nName]]).replace(/\d+/g, '#').slice(0, 40)}`
    return `${edge}: ${name}`
  }
  const total = sum[0]
  const out = []
  const print = (group, level) => {
    if (level > depth) return
    const groups = new Map()
    for (const i of group) for (const k of kids.get(i) ?? []) {
      const key = label(k)
      if (!groups.has(key)) groups.set(key, { size: 0, list: [] })
      const g = groups.get(key)
      g.size += sum[k]
      g.list.push(k)
    }
    for (const [key, g] of [...groups].sort((a, b) => b[1].size - a[1].size)) {
      if (g.size < total * least) break
      out.push(`${'  '.repeat(level)}${(g.size / 1e6).toFixed(1)} MB ×${g.list.length} ${key}`)
      print(g.list, level + 1)
    }
  }
  print([0], 0)
  // By kind too: the biggest classes on their own.
  const by = new Map()
  for (let i = 0; i < N; i++) {
    const kind = nTypes[nodes[i * W + nType]]
    const key = /string/.test(kind) ? '(text)' : `${kind} ${String(strings[nodes[i * W + nName]]).slice(0, 50)}`
    const g = by.get(key) ?? [0, 0]
    g[0] += nodes[i * W + nSize]
    g[1]++
    by.set(key, g)
  }
  const kinds = [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 16).map(([k, [s, c]]) => `${(s / 1e6).toFixed(1)} MB ×${c} ${k}`)
  return { total: +(total / 1e6).toFixed(1), tree: out, kinds }
}
if (process.argv[1]?.endsWith('snapshot.mjs') && process.argv[2]) {
  const r = explain(process.argv[2])
  console.log(r.total, '\n' + r.tree.join('\n'), '\n' + r.kinds.join('\n'))
}
