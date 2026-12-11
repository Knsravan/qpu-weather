import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from '@/components/liquid-glass/glass-accordion'
import { BarList, ChainDiagram, DriftChart, PairedChart, StalenessChart } from './charts'
import { chip, fx, LNAME, pct, type Research, type Run } from './data'
import { Bar, Kpi, Note, Panel, Stats, Table } from './ui'

type P = { run: Run; runs: Run[]; R: Research | null }
const ALL = 'All runs'

const rawOf = (run: Run, l: string, b: string) => run.results.find((x) => x.layout === l && x.benchmark === b)
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const tone = (e: number) => (e < 0.01 ? 'var(--good)' : e < 0.05 ? 'var(--warn)' : 'var(--bad)')

/* ---------------- Overview ---------------- */
export function Overview({ run, runs, R }: P) {
  const devRuns = runs.filter((r) => r.backend === run.backend)
  const ratio = run.calibration_summary.median_readout_measured_over_reported
  const pick = (l: string) => ['ghz', 'mirror'].map((b) => rawOf(run, l, b)?.scores.raw).filter((v): v is number => v != null)
  const oS = avg(pick('best')), vS = avg(pick('vendor'))
  const lays = ['best', 'vendor', 'qiskit', 'naive'].filter((l) => run.layouts[l])
  const costs = (['best', 'vendor', 'naive'] as const).filter((l) => run.layouts[l]).map((l) => ({
    label: LNAME[l], value: run.layouts[l].cost, color: l === 'best' ? 'var(--good)' : l === 'vendor' ? 'var(--accent2)' : 'var(--muted)',
  }))
  const ent = run.entanglement && Object.keys(run.entanglement).length ? run.entanglement : null
  const cell = (l: string, b: string) => {
    const r = rawOf(run, l, b)
    if (!r) return '—'
    const ci = r.scores.ci95?.raw
    return <span className="tabular-nums">{r.scores.raw.toFixed(3)}{ci && <small className="ml-1 text-[var(--muted)]">±{((ci[1] - ci[0]) / 2).toFixed(3)}</small>}</span>
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Datasheet agreement" value={ratio} suffix="×" foot="median measured ÷ IBM readout error" />
        <Kpi label="Our chain, raw score" value={oS} digits={3} tone={oS != null && vS != null ? (oS >= vS ? 'good' : 'bad') : undefined}
          foot={vS != null ? `IBM-guided chain: ${vS.toFixed(3)}` : 'GHZ + mirror average'} />
        <Kpi label={`Runs on ${chip(run.backend)}`} value={devRuns.length} digits={0} foot={`${runs.length} runs across all chips`} />
        <Kpi label="Qubits checked" value={run.qubits.length} digits={0} foot="every qubit, every run" />
      </div>

      <Panel title="Today's advice" lead={`${run.backend} · ${run.timestamp_utc.slice(0, 16).replace('T', ' ')} UTC. Use these qubits: the best connected chain by measured error.`}>
        <ChainDiagram run={run} />
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <h3 className="sub">Chain cost (lower is better)</h3>
            <BarList items={costs} max={Math.max(...costs.map((c) => c.value))} fmt={(v) => v.toFixed(3)} />
          </div>
          <div>
            <h3 className="sub">What actually happened (raw score, 1.0 = perfect)</h3>
            <Table head={['Chain', 'GHZ', 'Mirror', ...(ent ? ['Entangled?'] : [])]}
              rows={lays.map((l) => [
                <span>{LNAME[l]}<small className="block text-[var(--muted)]">{run.layouts[l].chain.map((q) => 'q' + q).join(' ')}</small></span>,
                cell(l, 'ghz'), cell(l, 'mirror'),
                ...(ent ? [ent[l] ? <span>{ent[l].readout.entangled ? 'yes' : 'not shown'} · F {ent[l].readout.fidelity.toFixed(2)}</span> : '—'] : []),
              ])} />
          </div>
        </div>
        {ent && <Note>Entangled? uses the GHZ fidelity F after readout correction: the qubits count as genuinely entangled only if the whole 95% range of F is above 0.5.</Note>}
      </Panel>
      {R && <StudyOverview R={R} />}
    </>
  )
}

function StudyOverview({ R }: { R: Research }) {
  const Pr = R.protocol ?? []
  const full = Pr.filter((p: any) => p.vendor && p.counts).length
  const ts = Pr.map((p: any) => Date.parse(p.t))
  const days = ts.length ? Math.round((Math.max(...ts) - Math.min(...ts)) / 864e5) : 0
  const pairs = (R.paired ?? []).filter((p: any) => !p.identical_chain)
  let w = 0, l = 0, t = 0
  pairs.forEach((p: any) => (p.d_vendor_raw_ci[0] > 0 ? w++ : p.d_vendor_raw_ci[1] < 0 ? l++ : t++))
  const BL = R.baselines ?? []
  const ab = R.predictive?.ablation ?? {}
  const se = R.sensitivity ?? {}
  return (
    <>
      <Panel eyebrow={ALL} title="How much data the study has" lead="Complete runs contain every part of the protocol. The target is 15 on one chip.">
        <Stats items={[[full, 'complete runs'], [Pr.length, 'runs in total'], [days, 'days covered']]} />
        <div className="mt-4"><Bar value={Math.min(full, 15)} max={15} h={8} /></div>
        <Note>{full >= 15 ? 'Target reached.' : `${15 - full} more complete runs to reach 15.`}</Note>
      </Panel>
      <Panel eyebrow={ALL} title="Is our chain better than the one IBM's numbers pick?" lead="Difference in raw score, ours minus IBM-guided, measured in the same job. Right of zero means ours was better; a bar that crosses zero is a tie.">
        <Stats items={[[w, 'ours better', 'good'], [l, 'IBM-guided better', 'bad'], [t, 'tie'], [(R.paired ?? []).length - pairs.length, 'same chain chosen']]} />
        <div className="mt-5"><PairedChart pairs={pairs} /></div>
      </Panel>
      {BL.length > 0 && (
        <Panel eyebrow={ALL} title="Against random chains and Qiskit's own choice" lead="Raw score at normal noise. Random: five valid chains drawn at random each run. Qiskit: the chain its noise-aware layout picks.">
          <Table head={['Run', 'Chip', 'Circuit', 'Ours', 'IBM-guided', 'Qiskit', 'Random (median)', 'Ours beats random']}
            rows={BL.map((b: any) => [b.run, chip(b.backend), b.bench, <b>{fx(b.best, 3)}</b>, fx(b.vendor, 3), fx(b.qiskit, 3), fx(b.random_median, 3), `${b.best_beats_random} / ${b.n_random}`])} />
        </Panel>
      )}
      <Panel eyebrow={ALL} title="Which parts of the chain score matter?" lead="Left: how well the score predicts the real error when one part is removed (higher is better). Right: how many different chains win as the weights change, per run.">
        <div className="grid gap-8 lg:grid-cols-2">
          <BarList items={Object.entries(ab).map(([k, v]) => ({ label: k, value: v as number, color: k.startsWith('full') ? 'var(--warn)' : 'var(--accent)' }))} max={0.7} />
          <BarList items={Object.keys(se).map((k) => ({ label: 'run ' + k, value: se[k].distinct_picks }))} max={15} fmt={(v) => String(v)} />
        </div>
      </Panel>
    </>
  )
}

/* ---------------- Datasheet ---------------- */
export function Datasheet({ run, R }: P) {
  const ratio = run.calibration_summary.median_readout_measured_over_reported
  const pos = Math.max(2, Math.min(98, (Math.log(ratio / 0.5) / Math.log(4)) * 100))
  const wq = (run.calibration_summary.worst_readout_qubits ?? []).slice(0, 3)
  const wm = Math.max(...wq.flatMap((w) => [w.measured, w.reported]), 0.0001)
  const qs = [...run.qubits].sort((a, b) => a.ro - b.ro)
  const pick = [...qs.slice(0, 5), ...qs.slice(-5)]
  const qmax = Math.max(...pick.map((q) => Math.max(q.ro, q.ro_rep ?? 0))) || 1
  return (
    <>
      <Panel title="Does reality match the datasheet?" lead="Median measured readout error ÷ IBM-reported (1.0× = agree).">
        <Kpi label="This run" value={ratio} suffix="×" />
        <div className="relative mt-6 h-2 rounded-full bg-gradient-to-r from-[var(--good)] via-[var(--track)] to-[var(--bad)]">
          <i className="marker" style={{ left: `${pos}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-[0.78rem] text-[var(--muted)]"><span>better than advertised</span><span>agree</span><span>worse than advertised</span></div>
        <h3 className="sub mt-8">Worst offenders</h3>
        <div className="flex flex-col gap-4">
          {wq.map((w, i) => (
            <div key={w.qubit} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3">
              <span className="font-semibold tabular-nums">q{w.qubit}</span>
              <div>
                <Bar value={w.measured} max={wm} color="var(--bad)" delay={i * 90} />
                <div className="mt-1.5"><Bar value={w.reported} max={wm} color="var(--muted)" delay={i * 90 + 60} h={6} /></div>
                <div className="mt-1 flex justify-between text-[0.8rem] text-[var(--muted)]"><span>measured {pct(w.measured)}</span><span>IBM says {pct(w.reported)}</span></div>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Five best and five worst qubits" lead="Measured readout error against IBM's figure. Green under 1%, amber 1–5%, red over 5%.">
        <div className="flex flex-col gap-3">
          {pick.map((q, i) => (
            <div key={q.q} className="grid grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,11rem)] items-center gap-3 text-[0.88rem]">
              <span className="font-semibold tabular-nums">q{q.q}</span>
              <div>
                <Bar value={q.ro} max={qmax} color={tone(q.ro)} delay={i * 50} />
                <div className="mt-1 flex justify-between text-[0.78rem] text-[var(--muted)]"><span>measured {pct(q.ro)}</span><span>IBM {pct(q.ro_rep)}</span></div>
              </div>
              <span className="text-[0.8rem] text-[var(--muted)]">1q sequence {pct(q.g1)} · IBM {pct(q.g1_rep)}</span>
            </div>
          ))}
        </div>
        <Note>The 1q sequence is the decay over 100 repeated gates on all qubits at once, so it also contains qubit decay and crosstalk. It is not comparable with IBM's single-gate figure and is used only to rank qubits.</Note>
      </Panel>
      {R && (
        <Panel eyebrow={ALL} title="Datasheet agreement in every run" lead="Median measured ÷ IBM readout error, rank agreement, and how many of the 156 qubits differ significantly (3-SE rule / false-discovery control / Bonferroni).">
          <Table head={['Run', 'Chip', 'Readout ratio (IQR)', 'Rank ρ', 'Flagged 3SE / BH / Bonf.', 'Sequence ratio', 'CZ decay ratio']}
            rows={(R.agreement ?? []).map((a: any) => [a.id, chip(a.backend), `${fx(a.ro_ratio)} (${fx(a.ro_iqr[0])}–${fx(a.ro_iqr[1])})`, fx(a.ro_rho), `${a.gt3se} / ${a.bh} / ${a.bonf}`, `${fx(a.seq_ratio, 1)}×`, a.cz_ratio ? `${fx(a.cz_ratio)}×` : '—'])} />
        </Panel>
      )}
    </>
  )
}

/* ---------------- Gates ---------------- */
export function Gates({ run, R }: P) {
  const RBN: Record<string, string> = { best: 'Our pick', vendor: "IBM's numbers" }
  const rows: React.ReactNode[][] = []
  const ratio = (a: number, b: number | null) => (b ? ` (${(a / b).toFixed(1)}×)` : '')
  Object.entries(run.rb ?? {}).forEach(([l, r]) => {
    r.qubits.forEach((q) => rows.push([RBN[l] ?? l, 'q' + q.qubit, pct(q.error_per_pulse, 3) + ratio(q.error_per_pulse, q.reported), pct(q.reported, 3)]))
    r.edges.forEach((e) => rows.push([RBN[l] ?? l, `q${e.a}–q${e.b}`, pct(e.error_per_2q_gate, 3) + ratio(e.error_per_2q_gate, e.reported), pct(e.reported, 3)]))
  })
  const rb = R?.rb ?? {}
  const DC = R?.decay_curves ?? {}
  const TM = R?.timing ?? []
  return (
    <>
      <Panel title="Gate errors, measured the standard way" lead="Randomized benchmarking on the chosen chains in this run: random sequences of operations followed by their exact undo. How fast success falls with length gives the error per gate, unaffected by misreads.">
        {rows.length ? <Table head={['Chain', 'Qubit / coupling', 'Our RB error per gate', 'IBM says']} rows={rows} /> : <p className="text-[var(--muted)]">This run has no randomized-benchmarking data. Pick a newer run.</p>}
        <Note>Run on all qubits of the chain at once, so it includes interference from neighbours, which IBM's isolated measurements do not.</Note>
      </Panel>
      {rb['1q'] && (
        <Panel eyebrow={ALL} title="Randomized benchmarking against IBM, all runs" lead="RB error ÷ IBM's published value. The quick decay test is shown for comparison; it also counts idle decay and crosstalk.">
          <Table head={['', 'RB ÷ IBM', 'Decay test ÷ IBM', 'Qubits / couplings']}
            rows={['1q', '2q'].map((k) => [k === '1q' ? 'Single-qubit' : 'Two-qubit', <b>{fx(rb[k].rb_over_rep)}×</b>, `${fx(rb[k].decay_over_rep, 1)}×`, rb[k].n])} />
        </Panel>
      )}
      {DC.q1?.n > 0 && (
        <Panel eyebrow={ALL} title="Is the decay a single exponential?" lead={<>Gates repeated 20–200 times (X) and 10–40 times (CZ), fitted as A·p<sup>K</sup>. A close to 1, and a curve that agrees with the one-point test, means the quick test was fine.</>}>
          <Stats items={[[fx(DC.q1.median_A), 'A, single-qubit'], [fx(DC.q2.median_A), 'A, two-qubit'], [fx(DC.q2.median_curve_over_single) + '×', 'CZ curve ÷ one-point test'],
            ...(TM.length ? [[fx(TM.reduce((a: number, x: any) => a + x.vendor_age_h, 0) / TM.length, 1) + ' h', "age of IBM's calibration"] as [string, string]] : [])]} />
        </Panel>
      )}
    </>
  )
}

/* ---------------- Fixes ---------------- */
export function Fixes({ run, runs, R }: P) {
  const devRuns = runs.filter((r) => r.backend === run.backend)
  const usable = devRuns.flatMap((r) => r.results.filter((x) => x.layout === 'best' && x.scores.zne_ok !== false && x.scores.zne != null && x.scores['readout+zne'] != null))
  const methods: [keyof typeof usable[0]['scores'], string][] = [['raw', 'do nothing special'], ['readout', 'undo reading mistakes'], ['zne', 'add noise, extrapolate to zero'], ['readout+zne', 'both together']]
  const rows = methods.map(([m, d]) => ({ m: String(m), d, mean: avg(usable.map((x) => x.scores[m] as number)) ?? 0 }))
  const bestM = rows.reduce((a, b) => (b.mean > a.mean ? b : a), rows[0])
  const rawErr = 1 - rows[0].mean || 1
  return (
    <>
      <Panel title="Which error fix works best?" lead={`How often the answer was wrong (shorter is better), averaged over ${devRuns.length} run(s) on ${run.backend}, our chain.`}>
        {usable.length ? (
          <div className="flex flex-col gap-4">
            {rows.map((r, i) => {
              const err = 1 - r.mean
              return (
                <div key={r.m} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,12rem)] items-center gap-4">
                  <div><div className="font-semibold">{r.m}</div><div className="text-[0.78rem] text-[var(--muted)]">{r.d}</div></div>
                  <Bar value={err} max={rawErr} color={r === bestM ? 'var(--good)' : 'var(--accent)'} delay={i * 120} />
                  <div className="text-[0.85rem] tabular-nums text-[var(--muted)]">{pct(err, 1)} wrong{r.m !== 'raw' && ` · ${((100 * (err - rawErr)) / rawErr).toFixed(0)}%`}</div>
                </div>
              )
            })}
          </div>
        ) : <p className="text-[var(--muted)]">No usable results on this chip yet.</p>}
        <Note>Percentage = change in mistakes compared with raw. ZNE scores of exactly 1.000 are the extrapolation clipped at 1, not a perfect chip.</Note>
      </Panel>
      {R && <StudyFixes R={R} />}
    </>
  )
}

function StudyFixes({ R }: { R: Research }) {
  const Z = R.zne ?? []
  let acc = 0, old = 0
  const zrows = Z.map((z: any) => {
    const c = [z.monotone, z.slope_t <= -3, z.a_ro_unclipped <= 1, Math.abs(z.gap_lin_exp ?? 0) <= 0.01]
    const ok = c.every(Boolean)
    if (ok) acc++
    if (z.slope < 0) old++
    return [z.run, z.layout, z.bench, z.raw.map((v: number) => fx(v, 3)).join(', '),
      ...c.map((b) => <span className={b ? 'text-[var(--good)]' : 'text-[var(--bad)]'}>{b ? '✓' : '✗'}</span>),
      fx(z.a_unclipped, 3), <b className={ok ? 'text-[var(--good)]' : 'text-[var(--bad)]'}>{ok ? 'accept' : 'refuse'}</b>]
  })
  const FZ = R.zne_fit ?? {}, L7 = R.lambda7_summary
  const E = R.equal_budget ?? []
  const k1 = E.filter((e: any) => e.rzne_full_ci && e.readout_ci && e.rzne_full_ci[0] > e.readout_ci[1]).length
  const k2 = E.filter((e: any) => e.rzne_eq_ci && e.readout_ci && e.rzne_eq_ci[0] > e.readout_ci[1]).length
  const VA = R.variants ?? {}
  return (
    <>
      <Panel eyebrow={ALL} title="Can each extrapolation be trusted?" lead="Z1 the score falls at every noise step · Z2 the slope is clearly negative · Z3 the estimate stays ≤ 1 before clipping · Z4 straight-line and exponential fits agree within 0.01.">
        <Stats items={[[Z.length, 'extrapolations'], [old, 'pass the old slope-only test'], [acc, 'pass all four checks', 'good']]} />
        <div className="mt-5">
          <GlassAccordion variant="tiles" collapsible>
            <GlassAccordionItem value="cases">
              <GlassAccordionTrigger>Show every case</GlassAccordionTrigger>
              <GlassAccordionContent>
                <Table head={['Run', 'Chain', 'Circuit', 'Raw at λ = 1, 3, 5', 'Z1', 'Z2', 'Z3', 'Z4', 'Estimate', 'Verdict']} rows={zrows} />
              </GlassAccordionContent>
            </GlassAccordionItem>
          </GlassAccordion>
        </div>
      </Panel>
      {FZ.n > 0 && (
        <Panel eyebrow={ALL} title="Does a straight line really fit?" lead="How far the three noise points sit from the fitted line, compared with shot noise, and whether the line predicts a held-out λ = 7 point.">
          <Stats items={[[fx(FZ.rmse_median * 100, 2) + '%', 'median miss'], [`${FZ.rejected_p05_bh} / ${FZ.n}`, 'lines rejected'], [`${FZ.concave} / ${FZ.convex}`, 'bend down / up'],
            ...(L7 ? [[fx(L7.mae * 100, 1) + '%', 'average miss at λ = 7'] as [string, string]] : [])]} />
        </Panel>
      )}
      <Panel eyebrow={ALL} title="Is ZNE worth its extra shots?" lead="ZNE runs the circuit at three noise levels. With the same total shots as a plain run, is readout+ZNE still clearly ahead of readout correction alone?">
        <Stats items={[[`${k1} / ${E.length}`, 'clearly ahead with 3× the shots'], [`${k2} / ${E.length}`, 'clearly ahead at equal shots'], [`${R.rzne_best?.best} / ${R.rzne_best?.total}`, 'cases where readout+ZNE scored highest', 'good']]} />
      </Panel>
      {Object.keys(VA).length > 0 && (
        <Panel eyebrow={ALL} title="Wider, deeper and other random circuits" lead="GHZ on 3 and 7 qubits; mirror circuits at depth 6 and 12 and with two more random seeds. Mean raw score.">
          <Table head={['Chain · circuit', 'Mean raw score', 'Runs']}
            rows={Object.keys(VA).map((k) => [k.replace('best', 'ours').replace('vendor', 'IBM-guided').replace('/', ' · '), fx(VA[k].mean, 3), VA[k].n])} />
        </Panel>
      )}
    </>
  )
}

/* ---------------- Drift ---------------- */
export function Drift({ run, runs, R }: P) {
  const devRuns = runs.filter((r) => r.backend === run.backend)
  const other = runs.length - devRuns.length
  return (
    <>
      <Panel title={`Median readout error over time on ${run.backend}`}
        lead={`${devRuns.length} run(s) on this chip${other ? ` · ${other} run(s) on other chips hidden (pick one in the run selector)` : ''}.`}>
        <div className="mb-3 flex flex-wrap gap-5 text-[0.82rem] text-[var(--muted)]">
          <span className="flex items-center gap-2"><i className="legend-dot bg-[var(--accent)]" />measured by us</span>
          <span className="flex items-center gap-2"><i className="legend-dot bg-[var(--accent2)]" />reported by IBM (dashed)</span>
        </div>
        <DriftChart runs={devRuns} />
      </Panel>
      {R?.stability?.length > 0 && (
        <Panel eyebrow={ALL} title="How fast do the rankings go stale?" lead="Rank agreement of each qubit's value between two runs on the same chip, against the time between them (1 = same order, 0 = no relation). Time is on a log scale.">
          <StalenessChart points={R!.stability} />
        </Panel>
      )}
    </>
  )
}
