<p align="center">
  <a href="https://qwp.qd.je">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
      <img alt="Qubit Weather Report. The chip, as it really is." src="assets/hero-light.svg" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://qwp.qd.je">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/button-dark.svg">
      <img alt="Open the live report" src="assets/button-light.svg" width="300">
    </picture>
  </a>
</p>

<p align="center"><sub>
  <a href="https://qwp.qd.je/research.html">Research</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="data/runs">Raw data</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#run-it-yourself">Run it yourself</a>
</sub></p>

<br>

## Measured. Not assumed.

Cloud quantum computers come with a datasheet: an error rate for every qubit and every connection. Almost everyone trusts it. Qubit Weather Report doesn’t. On a schedule, it runs small test programs on real IBM hardware, measures all 156 qubits itself, and puts the result next to what IBM publishes for the same chip on the same day.

No simulator results are ever published. Every number on the dashboard comes from a real run, and every run is saved in [`data/runs`](data/runs).

<br>

## Four questions, answered every run.

<table>
  <tr><td width="34%"><b>Does the chip match its datasheet?</b></td><td>Readout error for every qubit, measured and compared with IBM’s figure, with false-discovery control across all 156.</td></tr>
  <tr><td width="34%"><b>How good are the gates, really?</b></td><td>Randomized benchmarking on the chosen qubits: the standard method, unaffected by misreads.</td></tr>
  <tr><td width="34%"><b>Which qubits should I use?</b></td><td>The best connected 5-qubit chain by measured error, run head to head against the chain IBM’s own numbers would pick, and against the first five qubits.</td></tr>
  <tr><td width="34%"><b>Which error fix is worth it?</b></td><td>Raw, readout correction, zero-noise extrapolation, and both, scored on circuits whose correct answer is known in advance, including at an equal shot budget.</td></tr>
</table>

<br>

## What it has found so far.

*Three IBM chips (`ibm_fez`, `ibm_kingston`, `ibm_marrakesh`), October to December 2026. The [research page](https://qwp.qd.je/research.html) recomputes all of this after every run.*

- **The datasheet is right about the typical qubit and wrong about the tail.** Median measured readout error stays within about 7% of IBM’s figure, yet in every run a sizeable share of qubits differs significantly at the time of measurement.
- **IBM’s gate figures hold up.** Randomized benchmarking lands at roughly 1.2× (single-qubit) and 1.4× (two-qubit) the published values.
- **Measuring the chip yourself is not automatically better.** It reliably beats picking the first five qubits, but against the chain IBM’s numbers suggest, the head-to-head record is even so far.
- **Readout correction plus extrapolation is the strongest fix, when the extrapolation can be trusted.** Each case is checked four ways before a mitigated score is reported.

<br>

## How a run works.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/flow-dark.svg">
  <img alt="How a run works: calibrate, choose, benchmark, report" src="assets/flow-light.svg" width="100%">
</picture>

Each run uses well under a minute of quantum-computer time and fits in IBM’s free plan.

<br>

## Run it yourself.

```bash
git clone https://github.com/Knsravan/qpu-weather && cd qpu-weather
pip install -e ".[dev]"
pytest                                    # no quantum computer needed

export IBM_QUANTUM_TOKEN=...              # from your IBM Quantum account
qpu-weather run --backend ibm_fez         # one real run
qpu-weather aggregate                     # rebuild the dashboard data
python -m http.server -d docs             # open the dashboard locally
```

**Automate it.** Add the `IBM_QUANTUM_TOKEN` secret under *Settings → Secrets and variables → Actions*, and point *Settings → Pages* at `main` / `docs`. The *Qubit weather report* workflow then runs on its schedule, commits each result, and the site updates itself. It stops cleanly when the plan’s monthly time runs out.

<br>

<details>
<summary><b>Methods and honest limitations</b></summary>

<br>

- **Scores** are the probability of the known-correct output (1.0 is perfect). The GHZ population score alone cannot tell entanglement from a classical mix, so parity-oscillation checks report a fidelity *F*; *F* above 0.5 across its whole 95% range means genuine entanglement.
- **Intervals** are 95% bootstrap intervals that include the uncertainty of the readout calibration. Differences between chains and methods use paired bootstrap intervals, not overlapping ranges.
- **Two-qubit and single-qubit decay tests** used inside the chain cost are quick estimates that include idle decay and crosstalk. They are ranking signals, not error rates; randomized benchmarking is the reference.
- **Zero-noise extrapolation** is accepted only if the score falls at every noise step, the slope is clearly negative, the estimate stays at or below 1 before clipping, and linear and exponential fits agree.
- **IBM publishes no uncertainty** for its figures, so a flagged qubit means “different when we measured”, not “IBM was wrong”.
- Results describe specific chips on specific days. Runs minutes apart are not independent samples.

</details>

<details>
<summary><b>Project layout</b></summary>

<br>

```
src/qpu_weather/
  backend.py       IBM backend (or a dev-only simulator, never published)
  calibration.py   per-qubit readout and gate checks, measured vs published
  twoq.py          two-qubit decay test across every coupling
  layout.py        chain search and the chain cost
  benchmarks.py    GHZ, mirror and parity circuits
  rb.py            randomized benchmarking
  mitigation.py    readout correction, circuit folding, extrapolation
  experiment.py    one complete run
  aggregate.py     dashboard data
scripts/research.py  the research analyses behind the paper
docs/                dashboard and research page (GitHub Pages)
data/runs/           every real run, as JSON
```

</details>

<br>

<p align="center"><sub>Built by <a href="https://github.com/Knsravan">Nadimpalli Sravan Kumar</a> with the Quantum Innovation Cell, Dr. RVR NRI Institute of Technology. MIT licensed.</sub></p>
