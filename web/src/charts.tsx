import { useState } from 'react'
import { fx, med, pct, type Run } from './data'

/** The recommended chain: five qubits joined by a flowing wire. */
export function ChainDiagram({ run }: { run: Run }) {
  const chain = run.layouts.best.chain
  const by = Object.fromEntries(run.qubits.map((q) => [q.q, q]))
  const W = 640, pad = 60, y = 64
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (chain.length - 1)
  const d = chain.map((_, i) => `${i ? 'L' : 'M'}${x(i)},${y}`).join('')
  return (
    <svg viewBox={`0 0 ${W} 150`} className="chain w-full" role="img" aria-label={'Recommended chain: ' + chain.map((q) => 'q' + q).join(', ')}>
      <path d={d} className="wire" />
      <path d={d} className="flow" />
      {chain.map((q, i) => (
        <g key={q} className="node" style={{ animationDelay: `${120 + i * 90}ms` }}>
          <circle cx={x(i)} cy={y} r={32} />
          <text x={x(i)} y={y + 7} textAnchor="middle" className="nq">q{q}</text>
          <text x={x(i)} y={y + 60} textAnchor="middle" className="ns">{by[q] ? pct(by[q].ro, 1) + ' misread' : ''}</text>
        </g>
      ))}
    </svg>
  )
}

/** Median readout error over time on one chip: measured (solid) and IBM-reported (dashed). */
export function DriftChart({ runs }: { runs: Run[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 1000, H = 300, L = 64, R = 20, T = 16, B = 40
  const meas = runs.map((r) => med(r.qubits.map((q) => q.ro)))
  const rep = runs.map((r) => {
    const v = r.qubits.map((q) => q.ro_rep).filter((x): x is number => x != null)
    return v.length ? med(v) : null
  })
  const max = Math.max(...meas, ...rep.filter((v): v is number => v != null)) * 1.25 || 1
  const x = (i: number) => L + (runs.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (runs.length - 1))
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const path = (vals: (number | null)[]) => vals.map((v, i) => (v == null ? '' : `${i ? 'L' : 'M'}${x(i)},${y(v)}`)).join('')
  const sameDay = runs.length > 1 && runs[0].timestamp_utc.slice(0, 10) === runs[runs.length - 1].timestamp_utc.slice(0, 10)
  const lab = (r: Run) => (sameDay ? r.timestamp_utc.slice(11, 16) + ' UTC' : r.timestamp_utc.slice(5, 10))
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="Median readout error over time">
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity=".28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="grid" />
            <text x={L - 10} y={y(max * f) + 4} textAnchor="end">{pct(max * f)}</text>
          </g>
        ))}
        {runs.length > 1 && <path d={path(meas) + `L${x(runs.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#area)" className="fade-in" />}
        <path d={path(rep)} className="line dashed" stroke="var(--accent2)" />
        <path d={path(meas)} className="line draw" stroke="var(--accent)" pathLength={1} />
        {runs.length > 1 && [0, runs.length - 1].map((i, k) => (
          <text key={i} x={x(i)} y={H - 12} textAnchor={k ? 'end' : 'start'}>{lab(runs[i])}</text>
        ))}
        {runs.map((_, i) => (
          <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} tabIndex={0} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
            <rect x={x(i) - 14} y={T} width={28} height={H - T - B} fill="transparent" />
            {rep[i] != null && <circle cx={x(i)} cy={y(rep[i]!)} r={hover === i ? 7 : 5} fill="var(--accent2)" className="dot" />}
            <circle cx={x(i)} cy={y(meas[i])} r={hover === i ? 7 : 5} fill="var(--accent)" className="dot" />
          </g>
        ))}
      </svg>
      {hover != null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(meas[hover]) / H) * 100}%` }}>
          <b>{runs[hover].timestamp_utc.slice(0, 16).replace('T', ' ')} UTC</b>
          <br />measured {pct(meas[hover])}
          <br />IBM reported {pct(rep[hover])}
        </div>
      )}
    </div>
  )
}

/** Labelled horizontal bars. */
export function BarList({ items, max, fmt = (v) => fx(v) }: { items: { label: string; value: number; color?: string }[]; max: number; fmt?: (v: number) => string }) {
  return (
    <div className="flex flex-col gap-2.5">
      {items.map((it, i) => (
        <div key={it.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-[0.88rem]">
          <span className="truncate text-[var(--muted)]">{it.label}</span>
          <div className="overflow-hidden rounded-full bg-[var(--track)]" style={{ height: 10 }}>
            <div className="grow-x h-full rounded-full" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%`, background: it.color ?? 'var(--accent)', animationDelay: `${i * 70}ms` }} />
          </div>
          <span className="text-right tabular-nums text-[var(--ink)]">{fmt(it.value)}</span>
        </div>
      ))}
    </div>
  )
}

type Pair = { run: number; bench: string; d_vendor_raw: number; d_vendor_raw_ci: [number, number] }
/** Paired differences with their 95% intervals: right of zero means our chain was better. */
export function PairedChart({ pairs }: { pairs: Pair[] }) {
  const lo = Math.min(-0.1, ...pairs.map((p) => p.d_vendor_raw_ci[0])) - 0.005
  const hi = Math.max(0.06, ...pairs.map((p) => p.d_vendor_raw_ci[1])) + 0.005
  const W = 900, L = 150, R = 20, row = 24, H = pairs.length * row + 44
  const X = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R)
  const ticks = [-0.1, -0.05, 0, 0.05].filter((t) => t >= lo && t <= hi)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="Paired differences, our chain minus IBM-guided">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={X(t)} x2={X(t)} y1={8} y2={H - 30} className={t === 0 ? 'zero' : 'grid'} />
          <text x={X(t)} y={H - 10} textAnchor="middle">{t > 0 ? '+' + t : t}</text>
        </g>
      ))}
      {pairs.map((p, i) => {
        const yy = 20 + i * row
        const [a, b] = p.d_vendor_raw_ci
        const c = a > 0 ? 'var(--good)' : b < 0 ? 'var(--bad)' : 'var(--muted)'
        return (
          <g key={i} className="pop" style={{ animationDelay: `${i * 35}ms` }}>
            <text x={L - 12} y={yy + 4} textAnchor="end">run {p.run} · {p.bench}</text>
            <line x1={X(a)} x2={X(b)} y1={yy} y2={yy} stroke={c} strokeWidth={4} strokeLinecap="round" />
            <circle cx={X(p.d_vendor_raw)} cy={yy} r={5.5} fill={c} />
          </g>
        )
      })}
    </svg>
  )
}

type Stab = { lag_h: number; ro?: number; ro_vendor?: number; cz?: number; seq?: number }
/** Rank agreement between two runs against the time between them (log scale). */
export function StalenessChart({ points }: { points: Stab[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; t: string } | null>(null)
  const maxD = Math.max(1, ...points.map((s) => s.lag_h / 24)) * 1.15, minD = 0.005, lg = Math.log10
  const W = 1000, L = 50, R = 24, T = 44, B = 40, H = 340
  const X = (d: number) => L + ((lg(Math.max(d, minD)) - lg(minD)) / (lg(maxD) - lg(minD))) * (W - L - R)
  const Y = (v: number) => T + (1 - Math.max(0, Math.min(1, v))) * (H - T - B)
  const ser: [keyof Stab, string, string][] = [
    ['ro', 'our readout', 'var(--accent)'],
    ['ro_vendor', 'IBM table', 'var(--good)'],
    ['cz', 'CZ decay', 'var(--warn)'],
    ['seq', 'X sequence', 'var(--bad)'],
  ]
  const ticks: [number, string][] = [[1 / 96, '15 min'], [1 / 24, '1 hour'], [1, '1 day'], [7, '1 week'], [30, '1 month'], [60, '2 months']]
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="Rank agreement against time between runs">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className="grid" />
            <text x={L - 10} y={Y(v) + 4} textAnchor="end">{v}</text>
          </g>
        ))}
        {ticks.filter(([d]) => d >= minD && d <= maxD).map(([d, l]) => (
          <g key={l}>
            <line x1={X(d)} x2={X(d)} y1={T} y2={H - B} className="grid" strokeDasharray="3 5" />
            <text x={X(d)} y={H - 14} textAnchor="middle">{l}</text>
          </g>
        ))}
        {ser.map(([k, lab, c], j) => (
          <g key={k}>
            <circle cx={L + 8 + j * 150} cy={16} r={6} fill={c} />
            <text x={L + 20 + j * 150} y={21} className="legend">{lab}</text>
            {points.map((s, i) =>
              s[k] == null ? null : (
                <circle key={i} cx={X(s.lag_h / 24)} cy={Y(s[k] as number)} r={5} fill={c} opacity={0.85} className="pop"
                  style={{ animationDelay: `${(i * 4 + j) * 12}ms` }}
                  onPointerEnter={() => setTip({ x: X(s.lag_h / 24), y: Y(s[k] as number), t: `${lab}: ρ ${fx(s[k] as number)} after ${s.lag_h < 48 ? fx(s.lag_h, 1) + ' h' : fx(s.lag_h / 24, 1) + ' days'}` })}
                  onPointerLeave={() => setTip(null)} />
              ),
            )}
          </g>
        ))}
      </svg>
      {tip && <div className="tip" style={{ left: `${(tip.x / W) * 100}%`, top: `${(tip.y / H) * 100}%` }}>{tip.t}</div>}
    </div>
  )
}
