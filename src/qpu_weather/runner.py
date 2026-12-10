"""Run circuits and return counts, on a real IBM backend or a local simulator."""

from __future__ import annotations

from qiskit import QuantumCircuit
from qiskit.transpiler.preset_passmanagers import generate_preset_pass_manager

import time

CREG = "c"
QUEUE_TIMEOUT_S = 1800  # give up if a job has not started running after 30 minutes (waiting is not billed)


class QueueTimeout(RuntimeError):
    """A job never left the queue (busy device, or the instance is out of QPU time)."""


def wait_until_running(job, timeout_s=QUEUE_TIMEOUT_S, poll_s=15, sleep=time.sleep, clock=time.monotonic):
    """Return once `job` is running/finished; cancel it and raise QueueTimeout if it stays queued."""
    start = clock()
    while True:
        status = str(getattr(job.status(), "name", job.status())).upper()
        if status not in ("INITIALIZING", "QUEUED", "VALIDATING"):
            return status
        if clock() - start > timeout_s:
            try:
                job.cancel()
            except Exception:
                pass
            raise QueueTimeout(
                f"job {job.job_id()} still {status} after {timeout_s}s; cancelled it. "
                "The device may be busy, or the IBM instance may be out of QPU time "
                "(check the instance usage page)."
            )
        sleep(poll_s)


def transpile_with_layout(circuits, backend, layout, optimization_level=1):
    """Transpile onto physical qubits `layout` (logical i -> physical layout[i])."""
    pm = generate_preset_pass_manager(
        optimization_level=optimization_level,
        backend=backend,
        initial_layout=layout,
        seed_transpiler=7,
    )
    return pm.run(circuits)


def translate_only(circuits, backend):
    """Re-express gates in the device's native set WITHOUT optimising.

    Needed after folding: inverting native gates can produce non-native ones (e.g. sxdg).
    Circuits must already be physical (full device width). Level 0 never cancels gates.
    """
    pm = generate_preset_pass_manager(optimization_level=0, backend=backend, seed_transpiler=7)
    return pm.run(circuits)


def _job_timing(job) -> dict:
    """When the job was created / started / finished on IBM, and the QPU seconds billed."""
    out = {"job_id": job.job_id()}
    try:
        m = job.metrics() or {}
        ts = m.get("timestamps", {}) or {}
        out.update({k: ts.get(k) for k in ("created", "running", "finished")})
        out["quantum_seconds"] = (m.get("usage") or {}).get("quantum_seconds")
    except Exception:
        pass
    return out


def run_counts(backend, circuits: list[QuantumCircuit], shots, simulated: bool, timing: list | None = None):
    """Execute already-transpiled circuits. Returns (one counts dict per circuit, job id).

    `shots` is one number for every circuit, or a list with one number per circuit.
    Bitstring convention (Qiskit): classical bit 0 is the RIGHTMOST character.
    If `timing` is a list, one timing record per submitted job is appended to it.
    """
    per = list(shots) if isinstance(shots, (list, tuple)) else [shots] * len(circuits)
    if len(per) != len(circuits):
        raise ValueError("need one shot count per circuit")
    if simulated:
        # the local simulator takes one shot count per call: run each group separately
        counts: list = [None] * len(circuits)
        for s in sorted(set(per)):
            idx = [i for i, v in enumerate(per) if v == s]
            result = backend.run([circuits[i] for i in idx], shots=s).result()
            for k, i in enumerate(idx):
                counts[i] = result.get_counts(k)
        return counts, None

    from qiskit_ibm_runtime import SamplerV2

    # Newer qiskit-ibm-runtime releases require every pub in one job to use the same
    # number of shots, so submit one job per distinct shot count and merge in order.
    sampler = SamplerV2(mode=backend)
    counts = [None] * len(circuits)
    job_ids = []
    for s in sorted(set(per), reverse=True):
        idx = [i for i, v in enumerate(per) if v == s]
        job = sampler.run([circuits[i] for i in idx], shots=s)
        wait_until_running(job)
        result = job.result()
        for k, i in enumerate(idx):
            counts[i] = getattr(result[k].data, CREG).get_counts()
        job_ids.append(job.job_id())
        if timing is not None:
            timing.append(_job_timing(job))
    return counts, ",".join(job_ids)
