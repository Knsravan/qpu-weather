import NumberFlow from '@number-flow/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Fades and lifts its children in when they scroll into view. */
export function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setOn(true), io.disconnect()), { rootMargin: '0px 0px -8% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} className={`reveal ${on ? 'is-in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  )
}

/** A plain panel: glass is for the controls, never the layout. */
export function Panel({ eyebrow, title, lead, children, delay = 0 }: { eyebrow?: string; title: ReactNode; lead?: ReactNode; children?: ReactNode; delay?: number }) {
  return (
    <Reveal delay={delay}>
      <section className="panel">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2 className="text-[1.35rem] font-semibold tracking-[-0.02em] text-[var(--ink)]">{title}</h2>
        {lead && <p className="mt-1.5 max-w-3xl text-[0.95rem] leading-relaxed text-[var(--muted)]">{lead}</p>}
        {children && <div className="mt-5">{children}</div>}
      </section>
    </Reveal>
  )
}

/** One number that rolls to its value. */
export function Kpi({ label, value, digits = 2, suffix = '', foot, tone }: { label: string; value: number | null; digits?: number; suffix?: string; foot?: ReactNode; tone?: 'good' | 'bad' }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => setShown(value ?? 0), 120)
    return () => clearTimeout(t)
  }, [value])
  return (
    <div className="kpi">
      <div className="text-[0.8rem] font-medium text-[var(--muted)]">{label}</div>
      <div className={`mt-2 text-[2.6rem] leading-none font-semibold tracking-[-0.035em] tabular-nums ${tone === 'good' ? 'text-[var(--good)]' : tone === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--ink)]'}`}>
        {value == null ? '—' : <NumberFlow value={shown} format={{ minimumFractionDigits: digits, maximumFractionDigits: digits }} suffix={suffix} />}
      </div>
      {foot && <div className="mt-2 text-[0.8rem] text-[var(--muted)]">{foot}</div>}
    </div>
  )
}

/** Small summary numbers in a row. */
export function Stats({ items }: { items: [ReactNode, string, ('good' | 'bad')?][] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(([v, l, tone], i) => (
        <div key={i} className="stat">
          <div className={`text-[1.5rem] font-semibold tracking-[-0.02em] tabular-nums ${tone === 'good' ? 'text-[var(--good)]' : tone === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--ink)]'}`}>{v}</div>
          <div className="mt-0.5 text-[0.8rem] text-[var(--muted)]">{l}</div>
        </div>
      ))}
    </div>
  )
}

/** A horizontal bar that grows in. */
export function Bar({ value, max, color = 'var(--accent)', delay = 0, h = 10 }: { value: number; max: number; color?: string; delay?: number; h?: number }) {
  const [w, setW] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => setW(Math.max(1.5, (value / (max || 1)) * 100)), 60 + delay)
    return () => clearTimeout(t)
  }, [value, max, delay])
  return (
    <div className="overflow-hidden rounded-full bg-[var(--track)]" style={{ height: h }}>
      <div className="h-full rounded-full transition-[width] duration-[1100ms] ease-[cubic-bezier(.2,.8,.2,1)]" style={{ width: `${w}%`, background: color }} />
    </div>
  )
}

export function Table({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="no-scrollbar overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const Note = ({ children }: { children: ReactNode }) => <p className="mt-4 text-[0.82rem] leading-relaxed text-[var(--muted)]">{children}</p>
