"""Protocol extensions asked for in the review of the first paper.

Everything here adds circuits to the existing two jobs; nothing changes how the original
numbers are computed, so old and new runs stay comparable.

  * qiskit_chain      - the chain Qiskit's own layout search picks (what most users get)
  * random_chains     - a few topologically valid chains drawn at random (fair baseline)
  * variant circuits  - GHZ on 3 and 7 qubits, mirror at depth 6 and 12, extra mirror seeds
  * lambda = 7        - one more noise factor, NOT used in the fit, to test the fit's prediction
  * decay curves      - the repeated-gate tests at several repeat counts (calibration.py)
  * timing            - vendor calibration time and when each job actually ran (runner.py)
"""

from __future__ import annotations

import numpy as np

from . import mitigation as mit
from .benchmarks import ghz, mirror
from .layout import all_chains, best_chain

N_RANDOM = 5
EXTRA_FACTOR = 7
X_REPEATS_CURVE = (20, 50, 200)  # even counts only (X^even = identity); plus the original 100
TWO_Q_REPEATS_CURVE = (10, 40)  # plus the original 20


def qiskit_chain(backend, n: int) -> list[int] | None:
    """Physical qubits Qiskit's preset pass manager (level 3, noise-aware) chooses for an n-qubit GHZ."""
    from qiskit.transpiler.preset_passmanagers import generate_preset_pass_manager

    qc, _ = ghz(n)
    try:
        pm = generate_preset_pass_manager(optimization_level=3, backend=backend, seed_transpiler=7)
        isa = pm.run(qc)
        layout = isa.layout.initial_index_layout(filter_ancillas=True)
        chain = [int(layout[i]) for i in range(n)]
    except Exception:
        return None
    return chain if len(set(chain)) == n else None


def is_path(chain, edges) -> bool:
    keys = {tuple(sorted(e)) for e in edges}
    return all(tuple(sorted((a, b))) in keys for a, b in zip(chain, chain[1:]))


def random_chains(edges, n: int, k: int = N_RANDOM, seed: int = 0) -> list[list[int]]:
    """k distinct valid chains (a path and its reverse count once), drawn uniformly."""
    seen, pool = set(), []
    for c in all_chains(edges, n):
        key = tuple(min(c, c[::-1]))
        if key not in seen:
            seen.add(key)
            pool.append(list(key))
    rng = np.random.default_rng(seed)
    idx = rng.choice(len(pool), size=min(k, len(pool)), replace=False)
    return [pool[i] for i in sorted(idx)]


def longest_chain(edges, n: int, qubit_cost, edge_cost) -> list[int] | None:
    try:
        return best_chain(edges, n, qubit_cost, edge_cost)
    except RuntimeError:
        return None


def variant_circuits(chain_len: int, chains: dict, chains7: dict):
    """(name, logical circuit, ideal set, physical chain) for the extra one-shot benchmarks."""
    out = []
    for lname, chain in chains.items():
        out.append((lname, "ghz3", *ghz(3), chain[:3]))
        if chains7.get(lname):
            out.append((lname, "ghz7", *ghz(7), chains7[lname]))
        for depth in (6, 12):
            out.append((lname, f"mirror_d{depth}", *mirror(chain_len, layers=depth, seed=11), chain))
        for seed in (21, 31):
            out.append((lname, f"mirror_s{seed}", *mirror(chain_len, layers=3, seed=seed), chain))
    return out


def binom_ci(p: float, shots: int) -> list[float]:
    se = float(np.sqrt(max(p * (1 - p), 1e-12) / max(shots, 1)))
    return [max(0.0, p - 1.96 * se), min(1.0, p + 1.96 * se)]


def single_score(counts: dict, ideal: set[str], matrices) -> dict:
    """Raw and readout-corrected score of one circuit at lambda = 1."""
    n = len(matrices)
    p = mit.counts_to_probs(counts, n)
    shots = sum(counts.values())
    raw = mit.mass_on(p, ideal, n)
    ro = mit.mass_on(mit.apply_readout_mitigation(p, matrices), ideal, n)
    return {"raw": raw, "readout": ro, "raw_ci95": binom_ci(raw, shots), "shots": shots}


def lambda7_check(raw_by_factor: dict, ro_by_factor: dict, factors=(1, 3, 5)) -> dict:
    """Does the line fitted at lambda 1, 3, 5 predict the measured score at lambda 7?"""
    out = {}
    for name, d in (("raw", raw_by_factor), ("readout", ro_by_factor)):
        ys = [d[str(f)] for f in factors]
        b, a = np.polyfit(np.asarray(factors, float), np.asarray(ys, float), 1)
        resid = [y - (a + b * f) for f, y in zip(factors, ys)]
        out[name] = {
            "measured_7": d.get(str(EXTRA_FACTOR)),
            "predicted_7": float(a + b * EXTRA_FACTOR),
            "fit_residuals": [float(r) for r in resid],
            "intercept_unclipped": float(a),
            "slope": float(b),
        }
    return out
