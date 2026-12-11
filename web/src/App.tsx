import { useEffect, useMemo, useState } from 'react'
import { GlassBadge, GlassButton, GlassTabs } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import { chip, loadAll, runLabel, type Research, type Run } from './data'
import { Datasheet, Drift, Fixes, Gates, Overview } from './views'

const VIEWS = [
  { value: 'overview', label: 'Overview' },
  { value: 'datasheet', label: 'Datasheet' },
  { value: 'gates', label: 'Gates' },
  { value: 'fixes', label: 'Fixes' },
  { value: 'drift', label: 'Drift' },
] as const
type View = (typeof VIEWS)[number]['value']
const viewFromHash = (): View => (VIEWS.find((v) => '#' + v.value === location.hash)?.value ?? 'overview')

function useTheme() {
  const [dark, setDark] = useState(() => {
    try {
      const s = localStorage.getItem('qwr-theme')
      if (s) return s === 'dark'
    } catch { /* storage blocked */ }
    return !matchMedia('(prefers-color-scheme: light)').matches
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try { localStorage.setItem('qwr-theme', dark ? 'dark' : 'light') } catch { /* storage blocked */ }
  }, [dark])
  // The glass samples the page's colours when it mounts, so remount it once the new theme has settled.
  const [glassKey, setGlassKey] = useState(String(dark))
  useEffect(() => {
    const t = setTimeout(() => setGlassKey(String(dark)), 560)
    return () => clearTimeout(t)
  }, [dark])
  return [dark, setDark, glassKey] as const
}

/** Fine grid on the page's own colour, fading out from the middle: something for clear glass to bend. */
function Backdrop() {
  return <div aria-hidden className="backdrop" />
}

export default function App() {
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [R, setR] = useState<Research | null>(null)
  const [error, setError] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [view, setView] = useState<View>(viewFromHash)
  const [dark, setDark, glassKey] = useTheme()

  useEffect(() => {
    loadAll().then(({ runs, research }) => {
      setRuns(runs)
      setR(research)
      if (runs.length) setSel(String(runs.length - 1))
    }).catch(() => setError(true))
  }, [])

  useEffect(() => {
    const on = () => setView(viewFromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const go = (v: string) => {
    history.replaceState(null, '', '#' + v)
    setView(v as View)
    scrollTo({ top: 0, behavior: 'smooth' })
  }

  const options = useMemo(
    () => (runs ?? []).map((r, i) => ({ value: String(i), label: runLabel(r) })).reverse(),
    [runs],
  )
  const run = runs && sel != null ? runs[+sel] : null
  const pickRun = (v: string | null) => {
    if (v == null || !runs) return
    setSel(v)
    const r = runs[+v]
    toast(`Run ${+v + 1} on ${chip(r.backend)}`, { description: `${r.timestamp_utc.slice(0, 16).replace('T', ' ')} UTC` })
  }

  const props = run && runs ? { run, runs, R } : null
  return (
    <>
      <Backdrop />
      <div aria-hidden className="topfade" />
      <header className="topbar">
        <GlassButton key={"logo" + glassKey} asChild size="lg" className="w-12 !px-0" aria-label="Source on GitHub">
          <a href="https://github.com/Knsravan/qpu-weather" target="_blank" rel="noreferrer">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <circle cx="12" cy="12" r="2.2" fill="currentColor" />
              <ellipse cx="12" cy="12" rx="9.5" ry="3.8" />
              <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)" />
              <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)" />
            </svg>
          </a>
        </GlassButton>
        <GlassTabs key={"tabs" + glassKey} aria-label="Section" size="lg" value={view} onValueChange={go} options={VIEWS.map((v) => ({ ...v }))} />
        <Switch label={dark ? "Dark" : "Light"} labelSide="left" theme={dark ? "dark" : "light"} checked={dark} onChange={setDark} size="sm" />
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 pb-24">
        <section className="hero">
          <h1>Qubit Weather Report</h1>
          <p>An independent, regularly repeated check of real IBM quantum computers: how they actually behave, and which fixes help most.</p>
          {runs && run && (
            <div className="mt-8 flex flex-wrap items-end gap-x-6 gap-y-4">
              <GlassSelect key={"sel" + glassKey} label="Run" options={options} value={sel} onValueChange={pickRun} className="w-[22rem] max-w-full" />
              <div className="flex h-12 items-center gap-3 text-[0.9rem] text-[var(--muted)]">
                <span className="relative">
                  <GlassBadge key={"badge" + glassKey} className="bg-emerald-600">Live</GlassBadge>
                </span>
                <span>{runs.length} real runs · {new Set(runs.map((r) => r.backend)).size} chips</span>
              </div>
            </div>
          )}
        </section>

        {error && <p className="panel text-[var(--muted)]">The data could not be loaded.</p>}
        {!runs && !error && <p className="mt-10 text-[var(--muted)]">Loading the latest runs…</p>}
        {runs && !runs.length && <p className="panel text-[var(--muted)]">No hardware run yet. The page fills in after the first one.</p>}

        {props && (
          <div key={view + sel} className="view flex flex-col gap-5">
            {view === 'overview' && <Overview {...props} />}
            {view === 'datasheet' && <Datasheet {...props} />}
            {view === 'gates' && <Gates {...props} />}
            {view === 'fixes' && <Fixes {...props} />}
            {view === 'drift' && <Drift {...props} />}
          </div>
        )}

        <footer className="mt-16 max-w-3xl text-[0.82rem] leading-relaxed text-[var(--muted)]">
          Scores are the probability of the known-correct output; ± is the 95% range from shot noise alone. The GHZ score only counts all-0 / all-1 outcomes,
          so it catches bit flips but cannot tell whether entanglement survived. Two-qubit errors used to choose a chain come from a quick repeated-gate test,
          not randomized benchmarking. <a className="underline" href="https://github.com/Knsravan/qpu-weather">Code and raw data</a>.
        </footer>
      </main>
      <GlassToaster />
    </>
  )
}
