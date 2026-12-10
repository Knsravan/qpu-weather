"""Full pipeline on the local noisy simulator. Proves the code runs end to end;
it says nothing about real quantum hardware."""

from qpu_weather.backend import get_backend
from qpu_weather.experiment import METHODS, run_experiment


def test_pipeline_runs_and_mitigation_helps_on_noisy_sim():
    handle = get_backend(simulate=True)
    r = run_experiment(handle, shots=2000, cal_shots=1000, chain_len=4)

    assert r["simulated"] is True
    assert {"naive", "vendor", "best"} <= set(r["layouts"]) <= {"naive", "vendor", "best", "qiskit"}
    assert len(r["results"]) == 2 * len(r["layouts"])  # every layout x 2 benchmarks
    assert len(r["calibration"]["qubits"]) == handle.target_backend.num_qubits

    for res in r["results"]:
        s = res["scores"]
        assert all(s[m] is None or 0.0 <= s[m] <= 1.0 for m in METHODS)
        # raw counts are saved so odd results can be re-checked later
        assert set(res["counts_by_factor"]) == {"1", "3", "5", "7"}  # 7 = held-out check
        assert "lambda7_check" in res
        lo, hi = s["ci95"]["raw"]
        assert lo <= s["raw"] <= hi
        # readout noise dominates on this fake device, so mitigation must beat raw
        assert s["readout"] > s["raw"]

    # entanglement check and randomized benchmarking come with every run
    assert set(r["entanglement"]) == set(r["layouts"])
    assert 0.0 <= r["entanglement"]["best"]["readout"]["fidelity"] <= 1.0
    assert set(r["rb"]) == {"best", "vendor"}
    assert len(r["rb"]["best"]["edges"]) == 3  # chain of 4 -> 3 couplings

    # the independent health check should land near the (noisy) simulator's truth
    med = r["calibration_summary"]["median_readout_measured_over_reported"]
    assert 0.5 < med < 2.0


def test_schema4_extensions_are_recorded():
    handle = get_backend(simulate=True)
    r = run_experiment(handle, shots=500, cal_shots=500, chain_len=4)
    assert r["schema"] == 4 and "jobs" in r and "finished_utc" in r
    kinds = {e["kind"] for e in r["extras"]}
    assert kinds == {"random_baseline", "variant"}
    names = {e["benchmark"] for e in r["extras"] if e["kind"] == "variant"}
    assert {"ghz3", "mirror_d6", "mirror_d12", "mirror_s21", "mirror_s31"} <= names
    q = r["calibration"]["qubits"][0]
    assert set(q["x_survival"]) == {"20", "50", "100", "200"}
    e = r["calibration"]["edges"][0]
    assert set(e["survival_x"]) == {"10", "20", "40"}


def test_core_only_keeps_schema3():
    handle = get_backend(simulate=True)
    r = run_experiment(handle, shots=300, cal_shots=300, chain_len=4, extended=False)
    assert r["schema"] == 3 and r["extras"] == [] and set(r["layouts"]) == {"naive", "vendor", "best"}
