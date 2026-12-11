// Shapes of docs/data/history.json and docs/data/research.json (written by the pipeline).
export type Scores = {
  raw: number
  readout: number
  zne: number | null
  'readout+zne': number | null
  zne_ok?: boolean
  ci95?: Record<string, [number, number]>
  equal_budget?: { ci95: Record<string, [number, number]> }
}
export type Result = { layout: string; benchmark: string; chain: number[]; scores: Scores }
export type Qubit = { q: number; ro: number; g1: number; ro_rep: number | null; g1_rep: number | null }
export type Ent = { readout: { fidelity: number; ci95: [number, number]; entangled: boolean } }
export type RBRow = {
  qubits: { qubit: number; error_per_pulse: number; reported: number | null }[]
  edges: { a: number; b: number; error_per_2q_gate: number; reported: number | null }[]
}
export type Run = {
  timestamp_utc: string
  backend: string
  layouts: Record<string, { chain: number[]; cost: number }>
  results: Result[]
  calibration_summary: {
    median_readout_measured_over_reported: number
    worst_readout_qubits?: { qubit: number; measured: number; reported: number }[]
  }
  entanglement?: Record<string, Ent>
  rb?: Record<string, RBRow>
  qubits: Qubit[]
}

// research.json is large and loosely typed; each view reads the parts it needs.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Research = Record<string, any>

export async function loadAll(): Promise<{ runs: Run[]; research: Research | null }> {
  const h = await fetch('data/history.json', { cache: 'no-store' }).then((r) => r.json())
  let research: Research | null = null
  try {
    research = await fetch('data/research.json', { cache: 'no-store' }).then((r) => r.json())
  } catch {
    research = null
  }
  return { runs: h.runs ?? [], research }
}

export const LNAME: Record<string, string> = {
  best: 'Our pick',
  vendor: "IBM's numbers",
  qiskit: "Qiskit's pick",
  naive: 'First 5 qubits',
}

export const pct = (x: number | null | undefined, d = 2) => (x == null || isNaN(x) ? '—' : (x * 100).toFixed(d) + '%')
export const fx = (x: number | null | undefined, d = 2) => (x == null || isNaN(x) ? '—' : Number(x).toFixed(d))
export const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
export const chip = (b: string) => b.replace('ibm_', '')

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const runLabel = (r: Run) => {
  const d = new Date(r.timestamp_utc)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} · ${r.timestamp_utc.slice(11, 16)} UTC · ${chip(r.backend)}`
}
