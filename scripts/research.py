"""Research analyses behind the revised paper and docs/research.html.
Usage: python scripts/research.py data/runs docs/data
Reads only real (non-simulated) run files and writes <out_dir>/research.json.
No hardware jobs. Needs the [research] extra (scipy, pandas)."""
import json, glob, sys, os, itertools, math
from datetime import datetime
import numpy as np
from scipy import stats

RUNS, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(2026)
B = int(os.environ.get("QWR_BOOT", "2000"))

runs = []
for f in sorted(glob.glob(os.path.join(RUNS, "*.json"))):
    d = json.load(open(f))
    if d.get("simulated"):
        continue
    d["_t"] = datetime.fromisoformat(d["timestamp_utc"].replace("Z", "+00:00"))
    runs.append(d)
for i, d in enumerate(runs, 1):
    d["_id"] = i
R = {}

# ---------- helpers ----------
def qtab(d):
    return {q["qubit"]: q for q in d["calibration"]["qubits"]}

def etab(d):
    e = d["calibration"].get("edges") or []
    return {(x["a"], x["b"]): x for x in e}

def adj_from(edges):
    a = {}
    for (u, v) in edges:
        a.setdefault(u, set()).add(v); a.setdefault(v, set()).add(u)
    return a

def all_paths(adj, n=5):
    out = []
    def ext(p):
        if len(p) == n:
            out.append(tuple(p)); return
        for nb in sorted(adj[p[-1]]):
            if nb not in p:
                ext(p + [nb])
    for s in sorted(adj):
        ext([s])
    return out

def canon(p):
    return min(p, p[::-1])

def ekey(E, a, b):
    return (a, b) if (a, b) in E else (b, a)

def components(d, path, source="measured"):
    Q, E = qtab(d), etab(d)
    if source == "measured":
        ro = sum(Q[q]["readout_error"] for q in path)
        sq = sum(Q[q]["gate_error_1q"] for q in path)
        tq = sum(E[ekey(E, a, b)]["gate_error_2q"] for a, b in zip(path, path[1:]))
    else:
        ro = sum(Q[q]["reported_readout_error"] or 1.0 for q in path)
        sq = sum(Q[q]["reported_gate_error_1q"] or 1.0 for q in path)
        tq = sum(E[ekey(E, a, b)]["reported_gate_error_2q"] or 1.0 for a, b in zip(path, path[1:]))
    return ro, sq, tq

# ---------- 0. protocol table ----------
proto = []
for d in runs:
    proto.append(dict(id=d["_id"], t=d["timestamp_utc"], backend=d["backend"], schema=d["schema"],
                      twoq="edges" in d["calibration"], vendor="vendor" in d["layouts"],
                      counts=any("counts_by_factor" in r for r in d["results"]),
                      rb="rb" in d, parity="entanglement" in d,
                      bench_circuits=len(d["results"]) * 3))
R["protocol"] = proto

# ---------- 1. datasheet agreement with multiple-comparison control ----------
def bh(p, alpha=0.05):
    p = np.asarray(p); m = len(p); o = np.argsort(p)
    thr = alpha * np.arange(1, m + 1) / m
    passed = p[o] <= thr
    k = np.max(np.where(passed)[0]) + 1 if passed.any() else 0
    rej = np.zeros(m, bool); rej[o[:k]] = True
    return rej

agree = []
for d in runs:
    N = d["calibration"]["shots"]
    qs = [q for q in d["calibration"]["qubits"] if q["reported_readout_error"]]
    m = np.array([q["readout_error"] for q in qs]); r = np.array([q["reported_readout_error"] for q in qs])
    p01 = np.array([q["p01"] for q in qs]); p10 = np.array([q["p10"] for q in qs])
    se = 0.5 * np.sqrt((p01 * (1 - p01) + p10 * (1 - p10)) / N)
    se = np.maximum(se, 0.5 * np.sqrt(2 * 0.5 / N) / N)  # floor for zero counts
    z = (m - r) / se
    p = 2 * stats.norm.sf(np.abs(z))
    ratio = m / r
    row = dict(id=d["_id"], backend=d["backend"], n=len(qs), ro_ratio=float(np.median(ratio)),
               ro_iqr=[float(np.percentile(ratio, 25)), float(np.percentile(ratio, 75))],
               ro_rho=float(stats.spearmanr(m, r)[0]), gt3se=int((np.abs(z) > 3).sum()),
               bonf=int((p < 0.05 / len(qs)).sum()), bh=int(bh(p).sum()),
               above=int(((np.abs(z) > 3) & (z > 0)).sum()), gt2x=int((ratio > 2).sum()),
               expected_false_3se=float(len(qs) * 2 * stats.norm.sf(3)))
    g = np.array([q["gate_error_1q"] for q in qs]); gr = np.array([q["reported_gate_error_1q"] or np.nan for q in qs])
    ok = np.isfinite(gr) & (gr > 0)
    row["seq_ratio"] = float(np.median(g[ok] / gr[ok])); row["seq_rho"] = float(stats.spearmanr(g[ok], gr[ok])[0])
    if "edges" in d["calibration"]:
        E = d["calibration"]["edges"]
        em = np.array([e["gate_error_2q"] for e in E]); er = np.array([e["reported_gate_error_2q"] or np.nan for e in E])
        sat = er >= 0.999
        ok = np.isfinite(er) & ~sat & (er > 0)
        row.update(cz_ratio=float(np.median(em[ok] / er[ok])), cz_rho=float(stats.spearmanr(em[ok], er[ok])[0]),
                   cz_saturated=int(sat.sum()),
                   cz_z_med=float(np.median([e["gate_error_2q_z"] for e in E])),
                   cz_x_med=float(np.median([e["gate_error_2q_x"] for e in E])))
    agree.append(row)
R["agreement"] = agree

# ---------- 2. temporal stability (ibm_fez) ----------
fez = [d for d in runs if d["backend"] == "ibm_fez"]
stab = []
for a, b in itertools.combinations(fez, 2):
    lag_h = (b["_t"] - a["_t"]).total_seconds() / 3600
    Qa, Qb = qtab(a), qtab(b)
    qs = sorted(set(Qa) & set(Qb))
    ro = stats.spearmanr([Qa[q]["readout_error"] for q in qs], [Qb[q]["readout_error"] for q in qs])[0]
    sq = stats.spearmanr([Qa[q]["gate_error_1q"] for q in qs], [Qb[q]["gate_error_1q"] for q in qs])[0]
    rep = stats.spearmanr([Qa[q]["reported_readout_error"] for q in qs], [Qb[q]["reported_readout_error"] for q in qs])[0]
    row = dict(a=a["_id"], b=b["_id"], lag_h=lag_h, ro=ro, seq=sq, ro_vendor=rep)
    if "edges" in a["calibration"] and "edges" in b["calibration"]:
        Ea, Eb = etab(a), etab(b); es = sorted(set(Ea) & set(Eb))
        row["cz"] = stats.spearmanr([Ea[e]["gate_error_2q"] for e in es], [Eb[e]["gate_error_2q"] for e in es])[0]
    # top-20 overlap readout
    ta = set(sorted(qs, key=lambda q: Qa[q]["readout_error"])[:20]); tb = set(sorted(qs, key=lambda q: Qb[q]["readout_error"])[:20])
    row["top20_overlap"] = len(ta & tb)
    stab.append(row)
R["stability"] = stab

# ---------- 3. cost-function sensitivity, ablation, chain ageing ----------
simplex = [(i / 10, j / 10, round(1 - i / 10 - j / 10, 10)) for i in range(11) for j in range(11 - i)]
assert len(simplex) == 66
sens = {}
chain_cache = {}
for d in runs:
    if "edges" not in d["calibration"]:
        continue
    E = etab(d); adj = adj_from(E.keys())
    paths = sorted({canon(p) for p in all_paths(adj)})
    comp = np.array([components(d, p) for p in paths])
    chain_cache[d["_id"]] = (paths, comp)
    # normalise each component by its median over chains so weights are comparable
    scale = np.median(comp, axis=0)
    picks = []
    for w in simplex:
        c = (comp / scale) @ np.array(w)
        picks.append(paths[int(np.argmin(c))])
    default_w = np.array([1, 3, 1]) @ np.diag([1, 1, 1])
    c_def = comp @ np.array([1, 3, 1])
    default_pick = paths[int(np.argmin(c_def))]
    jac = [len(set(p) & set(default_pick)) / len(set(p) | set(default_pick)) for p in picks]
    sens[d["_id"]] = dict(n_paths=len(paths), distinct_picks=len(set(picks)), same_as_default=sum(p == default_pick for p in picks),
                          jaccard=jac, default_pick=list(default_pick), scale=list(map(float, scale)),
                          weights=simplex)
R["sensitivity"] = {k: {kk: vv for kk, vv in v.items() if kk not in ("jaccard", "weights")} | {"jaccard_mean": float(np.mean(v["jaccard"])), "jaccard_min": float(np.min(v["jaccard"]))} for k, v in sens.items()}
R["n_paths_ordered"] = len(all_paths(adj_from(etab(runs[1]).keys())))

# Predictive check: which component tracks observed raw error across evaluated chains
pts = []
for d in runs:
    if "edges" not in d["calibration"]:
        continue
    for r in d["results"]:
        if r["layout"] == "vendor" and d["layouts"]["vendor"]["chain"] == d["layouts"]["best"]["chain"]:
            continue
        ro, sq, tq = components(d, r["chain"])
        rro, rsq, rtq = components(d, r["chain"], "vendor")
        ok = r["scores"].get("zne_ok") is not False
        pts.append(dict(run=d["_id"], layout=r["layout"], bench=r["benchmark"], ro=ro, seq=sq, tq=tq,
                        vro=rro, vseq=rsq, vtq=rtq, err=1 - r["scores"]["raw"], naive_anom=not ok))
import pandas as pd  # noqa
P = pd.DataFrame(pts)
pred = {}
for bench in ["ghz", "mirror"]:
    s = P[(P.bench == bench) & ~P.naive_anom]
    pred[bench] = {k: float(stats.spearmanr(s[k], s.err)[0]) for k in ["ro", "seq", "tq", "vro", "vseq", "vtq"]}
    pred[bench]["n"] = int(len(s))
    pred[bench]["cost_default"] = float(stats.spearmanr(s.ro + 3 * s.seq + s.tq, s.err)[0])
    pred[bench]["cost_vendor"] = float(stats.spearmanr(s.vro + 3 * s.vseq + s.vtq, s.err)[0])
# weight scan of predictive Spearman (pooled benchmarks, z-normalised components)
s = P[~P.naive_anom].copy()
for k in ["ro", "seq", "tq"]:
    s[k + "_n"] = s[k] / s[k].median()
scan = []
for w in simplex:
    c = w[0] * s.ro_n + w[1] * s.seq_n + w[2] * s.tq_n
    rho = np.mean([stats.spearmanr(c[s.bench == b], s.err[s.bench == b])[0] for b in ["ghz", "mirror"]])
    scan.append((w, float(rho)))
scan.sort(key=lambda x: -x[1])
pred["scan_top5"] = scan[:5]; pred["scan_default"] = float(np.mean([stats.spearmanr((s.ro + 3 * s.seq + s.tq)[s.bench == b], s.err[s.bench == b])[0] for b in ["ghz", "mirror"]]))
# ablation
abl = {}
for name, w in {"full (1,3,1)": (1, 3, 1), "no readout": (0, 3, 1), "no sequence": (1, 0, 1), "no two-qubit": (1, 3, 0), "readout only": (1, 0, 0), "sequence only": (0, 1, 0), "two-qubit only": (0, 0, 1)}.items():
    c = w[0] * s.ro + w[1] * s.seq + w[2] * s.tq
    abl[name] = float(np.mean([stats.spearmanr(c[s.bench == b], s.err[s.bench == b])[0] for b in ["ghz", "mirror"]]))
pred["ablation"] = abl
pred["n_chains"] = int(len(s) // 2)
R["predictive"] = pred
R["_scan_all"] = scan

# Chain ageing on ibm_fez: cost percentile of chain chosen at t, evaluated with data at t+k
age = []
fz = [d for d in fez if d["_id"] in chain_cache]
for a in fz:
    pick = canon(tuple(a["layouts"]["best"]["chain"]))
    vpick = canon(tuple(a["layouts"]["vendor"]["chain"])) if "vendor" in a["layouts"] else None
    for b in fz:
        if b["_t"] <= a["_t"]:
            continue
        paths, comp = chain_cache[b["_id"]]
        c = comp @ np.array([1, 3, 1]); order = np.argsort(c)
        rank = {paths[i]: k for k, i in enumerate(order)}
        row = dict(a=a["_id"], b=b["_id"], lag_d=(b["_t"] - a["_t"]).total_seconds() / 86400,
                   pct=100 * rank[pick] / len(paths), cost_ratio=float(c[paths.index(pick)] / c.min()))
        if vpick:
            row["vendor_pct"] = 100 * rank[vpick] / len(paths)
        age.append(row)
R["ageing"] = age
# where do evaluated chains rank (random baseline proxy)
rk = []
for d in runs:
    if d["_id"] not in chain_cache:
        continue
    paths, comp = chain_cache[d["_id"]]
    c = comp @ np.array([1, 3, 1])
    row = dict(id=d["_id"], median_cost=float(np.median(c)), q10=float(np.percentile(c, 10)), q90=float(np.percentile(c, 90)))
    for L in ["best", "vendor", "naive"]:
        if L in d["layouts"]:
            row[L] = 100 * float((c < c[paths.index(canon(tuple(d["layouts"][L]["chain"])))]).mean())
    rk.append(row)
R["chain_rank"] = rk

# ---------- 4. paired bootstrap with calibration propagation ----------
def probs_from_counts(cnt, n):
    p = np.zeros(2 ** n)
    for k, v in cnt.items():
        p[int(k, 2)] += v
    return p

def readout_correct(p, chain, Q, n, p01=None, p10=None):
    t = p.reshape([2] * n)  # axis 0 = MSB = qubit n-1
    for i, q in enumerate(chain):
        a, b = (Q[q]["p01"], Q[q]["p10"]) if p01 is None else (p01[i], p10[i])
        A = np.array([[1 - a, b], [a, 1 - b]])
        ax = n - 1 - i
        t = np.moveaxis(np.tensordot(np.linalg.inv(A), t, axes=([1], [ax])), 0, ax)
    v = np.clip(t.reshape(-1), 0, None)
    return v / v.sum()

def ideal_idx(bench, n):
    return [0, 2 ** n - 1] if bench == "ghz" else [0]

def fit(lams, ys):
    lams = np.asarray(lams, float); ys = np.asarray(ys, float)
    b, a = np.polyfit(lams, ys, 1)
    res = ys - (a + b * lams)
    return a, b, res

LAMS = [1, 3, 5]
def methods_from(pbf, chain, Q, bench, n, p01=None, p10=None):
    I = ideal_idx(bench, n)
    raw = [pbf[l][I].sum() / pbf[l].sum() for l in LAMS]
    ro = [readout_correct(pbf[l] / pbf[l].sum(), chain, Q, n, p01, p10)[I].sum() for l in LAMS]
    a1, b1, _ = fit(LAMS, raw); a2, b2, _ = fit(LAMS, ro)
    return dict(raw=raw[0], readout=ro[0], zne=a1, rzne=a2, b_raw=b1, b_ro=b2)

boot = {}
zne_rows = []
for d in runs:
    Q = qtab(d); Ncal = d["calibration"]["shots"]
    for r in d["results"]:
        cbf = r.get("counts_by_factor")
        if not cbf:
            continue
        n = len(r["chain"])
        pbf = {l: probs_from_counts(cbf[str(l)], n) for l in LAMS}
        shots = {l: int(pbf[l].sum()) for l in LAMS}
        p01_0 = np.array([Q[q]["p01"] for q in r["chain"]]); p10_0 = np.array([Q[q]["p10"] for q in r["chain"]])
        base = methods_from(pbf, r["chain"], Q, r["benchmark"], n)
        draws = []
        for _ in range(B):
            bp = {l: rng.multinomial(shots[l], pbf[l] / shots[l]).astype(float) for l in LAMS}
            p01 = rng.binomial(Ncal, p01_0) / Ncal; p10 = rng.binomial(Ncal, p10_0) / Ncal
            draws.append(methods_from(bp, r["chain"], Q, r["benchmark"], n, p01, p10))
        D = {k: np.array([x[k] for x in draws]) for k in draws[0]}
        boot[(d["_id"], r["layout"], r["benchmark"])] = (base, D)
        # ZNE diagnostics
        raw = [pbf[l][ideal_idx(r["benchmark"], n)].sum() / shots[l] for l in LAMS]
        a, b, res = fit(LAMS, raw)
        se_b = D["b_raw"].std()
        mono = raw[0] > raw[1] > raw[2]
        # exponential: s = A exp(-c lam) fit through log
        if min(raw) > 0:
            cc, la = np.polyfit(LAMS, np.log(raw), 1); expo = float(np.exp(la))
        else:
            expo = None
        # goodness of fit: one degree of freedom left after a line through three points.
        # residuals divided by binomial shot noise give a chi-square with 1 dof.
        var = np.array([max(x * (1 - x), 1e-9) / shots[l] for x, l in zip(raw, LAMS)])
        w = 1 / var
        bw, aw = np.polyfit(LAMS, raw, 1, w=np.sqrt(w))
        chi2 = float(np.sum(w * (np.array(raw) - (aw + bw * np.array(LAMS))) ** 2))
        zne_rows.append(dict(chi2_lin=chi2, p_lin=float(stats.chi2.sf(chi2, 1)), resid=[float(x) for x in res],
                             resid_over_se=[float(x) for x in res / np.sqrt(var)],
                             run=d["_id"], backend=d["backend"], layout=r["layout"], bench=r["benchmark"], raw=raw,
                             slope=b, slope_se=float(se_b), slope_t=float(b / se_b), monotone=bool(mono),
                             rmse=float(np.sqrt(np.mean(res ** 2))), curvature=float(raw[0] - 2 * raw[1] + raw[2]),
                             a_unclipped=float(a), a_ro_unclipped=float(base["rzne"]), exp_intercept=expo,
                             gap_lin_exp=(None if expo is None else float(expo - a))))
R["zne"] = zne_rows

def ci(x):
    return [float(np.percentile(x, 2.5)), float(np.percentile(x, 97.5))]

pair = []
for (rid, lay, bench), (base, D) in boot.items():
    if lay != "best":
        continue
    v = boot.get((rid, "vendor", bench))
    nv = boot.get((rid, "naive", bench))
    row = dict(run=rid, bench=bench)
    for m in ["raw", "readout", "zne", "rzne"]:
        row[m] = float(base[m]); row[m + "_ci"] = ci(D[m])
        if v:
            dd = D[m] - v[1][m]; row["d_vendor_" + m] = float(base[m] - v[0][m]); row["d_vendor_" + m + "_ci"] = ci(dd)
        if nv:
            dd = D[m] - nv[1][m]; row["d_naive_" + m] = float(base[m] - nv[0][m]); row["d_naive_" + m + "_ci"] = ci(dd)
    # within-chain method differences
    for m1, m2 in [("rzne", "readout"), ("rzne", "zne"), ("readout", "raw")]:
        dd = D[m1] - D[m2]; row[f"{m1}-{m2}"] = float(base[m1] - base[m2]); row[f"{m1}-{m2}_ci"] = ci(dd)
    row["identical_chain"] = bool(v) and [x for x in runs if x["_id"] == rid][0]["layouts"]["vendor"]["chain"] == [x for x in runs if x["_id"] == rid][0]["layouts"]["best"]["chain"]
    pair.append(row)
R["paired"] = pair

# CI width with vs without calibration propagation (one example)
k = next(iter(boot)); base, D = boot[k]
R["ci_width_example"] = dict(key=list(map(str, k)), readout_with_cal=float(np.diff(ci(D["readout"]))[0]))

# ---------- 5. equal budget (stored) and all methods per chain ----------
eb = []
for d in runs:
    for r in d["results"]:
        s = r["scores"]
        if "equal_budget" in s and s.get("zne_ok"):
            eb.append(dict(run=d["_id"], layout=r["layout"], bench=r["benchmark"], readout_ci=s["ci95"]["readout"],
                           rzne_full_ci=s["ci95"]["readout+zne"], rzne_eq_ci=s["equal_budget"]["ci95"]["readout+zne"],
                           zne_eq_ci=s["equal_budget"]["ci95"]["zne"], raw_ci=s["ci95"]["raw"]))
R["equal_budget"] = eb

# method averages over all valid best-chain cases per device
mav = {}
for dev in sorted({d["backend"] for d in runs}):
    for lay in ["best", "vendor", "naive"]:
        rows = [(r["scores"]) for d in runs if d["backend"] == dev for r in d["results"] if r["layout"] == lay and r["scores"].get("zne") is not None]
        if rows:
            mav[f"{dev}/{lay}"] = {m: float(np.mean([1 - x[m] for x in rows])) for m in ["raw", "readout", "zne", "readout+zne"]} | {"n": len(rows)}
R["method_avg"] = mav
# how often readout+zne best
cnt = tot = clip = 0
for d in runs:
    for r in d["results"]:
        s = r["scores"]
        if s.get("zne") is None:
            continue
        tot += 1
        if s["readout+zne"] >= max(s["raw"], s["readout"], s["zne"]) - 1e-12:
            cnt += 1
        if s["readout+zne"] >= 0.9999:
            clip += 1
R["rzne_best"] = dict(best=cnt, total=tot, clipped=clip)

# ---------- 6. RB vs decay ----------
rbrows = []
for d in runs:
    if "rb" not in d:
        continue
    E = etab(d); Q = qtab(d)
    for lay, rb in d["rb"].items():
        for e in rb.get("edges", []):
            k = ekey(E, e["a"], e["b"])
            rbrows.append(dict(run=d["_id"], kind="2q", rb=e["error_per_2q_gate"], rep=e["reported"], decay=E[k]["gate_error_2q"]))
        for q in rb.get("qubits", []):
            rbrows.append(dict(run=d["_id"], kind="1q", rb=q["error_per_pulse"], rep=q["reported"], decay=Q[q["qubit"]]["gate_error_1q"]))
RB = pd.DataFrame(rbrows); R["rb_points"] = rbrows
rbs = {}
for kind in ["1q", "2q"]:
    s = RB[(RB.kind == kind) & (RB.rep > 0)]
    rbs[kind] = dict(n=int(len(s)), rb_over_rep=float(np.median(s.rb / s.rep)), rb_iqr=[float(np.percentile(s.rb / s.rep, 25)), float(np.percentile(s.rb / s.rep, 75))],
                     decay_over_rep=float(np.median(s.decay / s.rep)), rho_rb_rep=float(stats.spearmanr(s.rb, s.rep)[0]),
                     rho_decay_rb=float(stats.spearmanr(s.decay, s.rb)[0]), rho_decay_rep=float(stats.spearmanr(s.decay, s.rep)[0]))
R["rb"] = rbs

ent = []
for d in runs:
    for lay, e in (d.get("entanglement") or {}).items():
        ent.append(dict(run=d["_id"], layout=lay, F_raw=e["raw"]["fidelity"], F_raw_ci=e["raw"]["ci95"], C_raw=e["raw"]["coherence"], P_raw=e["raw"]["population"], F_ro=e["readout"]["fidelity"], entangled=e["raw"]["entangled"]))
R["entanglement"] = ent

# ---------- 7. goodness of fit of the ZNE line (all runs with counts) ----------
zr = [z for z in zne_rows]
R["zne_fit"] = dict(n=len(zr), rmse_median=float(np.median([z["rmse"] for z in zr])) if zr else None,
                    rmse_max=float(max([z["rmse"] for z in zr])) if zr else None,
                    rejected_p05=sum(z["p_lin"] < 0.05 for z in zr),
                    rejected_p05_bh=int(bh(np.array([z["p_lin"] for z in zr])).sum()) if zr else 0,
                    concave=sum(z["curvature"] < 0 for z in zr), convex=sum(z["curvature"] > 0 for z in zr))

# ---------- 8. schema-4 extensions (only runs that recorded them) ----------
ext_runs = [d for d in runs if d.get("schema", 0) >= 4]
R["schema4_runs"] = [d["_id"] for d in ext_runs]

# 8a. held-out lambda = 7: does the 1-3-5 line predict it?
l7 = []
for d in ext_runs:
    for r in d["results"]:
        c = r.get("lambda7_check")
        if c:
            l7.append(dict(run=d["_id"], layout=r["layout"], bench=r["benchmark"],
                           raw_meas=c["raw"]["measured_7"], raw_pred=c["raw"]["predicted_7"],
                           ro_meas=c["readout"]["measured_7"], ro_pred=c["readout"]["predicted_7"]))
R["lambda7"] = l7
if l7:
    err = np.array([x["raw_meas"] - x["raw_pred"] for x in l7])
    R["lambda7_summary"] = dict(n=len(l7), median_error=float(np.median(err)), mae=float(np.mean(np.abs(err))),
                                above_line=int((err > 0).sum()))

# 8b. baselines at lambda = 1: our chain against random valid chains and Qiskit's layout
bl = []
for d in ext_runs:
    raw1 = {(r["layout"], r["benchmark"]): r["scores"]["raw"] for r in d["results"]}
    for bench in ("ghz", "mirror"):
        rnd = [e["scores"]["raw"] for e in d.get("extras", []) if e["kind"] == "random_baseline" and e["benchmark"] == bench]
        if not rnd or ("best", bench) not in raw1:
            continue
        b = raw1[("best", bench)]
        bl.append(dict(run=d["_id"], backend=d["backend"], bench=bench, best=b, vendor=raw1.get(("vendor", bench)),
                       qiskit=raw1.get(("qiskit", bench)), random=rnd, random_median=float(np.median(rnd)),
                       best_beats_random=int(sum(b > x for x in rnd)), n_random=len(rnd)))
R["baselines"] = bl

# 8c. width, depth and seed variants
var = {}
for d in ext_runs:
    for e in d.get("extras", []):
        if e["kind"] == "variant":
            var.setdefault(f'{e["layout"]}/{e["benchmark"]}', []).append(e["scores"]["raw"])
R["variants"] = {k: dict(n=len(v), mean=float(np.mean(v)), values=v) for k, v in sorted(var.items())}

# 8d. decay curves: is the decay a single exponential?
def curve_fit_exp(ks, ys):
    ks, ys = np.asarray(ks, float), np.clip(np.asarray(ys, float), 1e-6, None)
    b, a = np.polyfit(ks, np.log(ys), 1)  # log y = log A + K log p
    return float(np.exp(a)), float(np.exp(b)), ys

dc = dict(q1=[], q2=[])
for d in ext_runs:
    for q in d["calibration"]["qubits"]:
        sv = q.get("x_survival")
        if sv and all(v is not None for v in sv.values()):
            ks = sorted(int(k) for k in sv); A, pp, _ = curve_fit_exp(ks, [sv[str(k)] for k in ks])
            dc["q1"].append(dict(run=d["_id"], qubit=q["qubit"], A=A, err_curve=1 - pp, err_single=q["gate_error_1q"]))
    for e in d["calibration"].get("edges", []):
        sv = e.get("survival_x")
        if sv and all(v is not None and v > 0 for v in sv.values()):
            ks = sorted(int(k) for k in sv); A, pp, _ = curve_fit_exp(ks, [sv[str(k)] for k in ks])
            dc["q2"].append(dict(run=d["_id"], a=e["a"], b=e["b"], A=A, err_curve=1 - pp, err_single=e["gate_error_2q_x"],
                                 rep=e["reported_gate_error_2q"]))
R["decay_curves"] = {k: dict(n=len(v), median_A=(float(np.median([x["A"] for x in v])) if v else None),
                             median_curve_over_single=(float(np.median([x["err_curve"] / x["err_single"] for x in v if x["err_single"] > 0])) if v else None))
                     for k, v in dc.items()}

# 8e. timing: how old was IBM's calibration when we measured?
tm = []
for d in ext_runs:
    v = d.get("vendor_properties_updated_utc")
    if v:
        age = (d["_t"] - datetime.fromisoformat(v.replace("Z", "+00:00"))).total_seconds() / 3600
        tm.append(dict(run=d["_id"], backend=d["backend"], vendor_age_h=float(age), jobs=d.get("jobs", [])))
R["timing"] = tm

# ---------- save ----------
def conv(o):
    if isinstance(o, (np.floating,)): return float(o)
    if isinstance(o, (np.integer,)): return int(o)
    if isinstance(o, tuple): return list(o)
    raise TypeError(type(o))
R["generated_from"] = [d["timestamp_utc"] + " " + d["backend"] for d in runs]
json.dump(R, open(os.path.join(OUT, "research.json"), "w"), default=conv)
print("done", len(runs), "runs")
