# Regenerate the data

You need:

- `ENGINE_DIR`: a git checkout of the RaMa-Scene engine at commit
  `d9113ca9ad38bc29d2a96392dabf74d70abf830e`, the one behind the shipped files (see
  [the shipped run](#the-shipped-run)).
- `DATASETS_DIR`: the matrices of **EXIOBASE v3.3.sm** (Franco Donati and Arjan de Koning,
  Zenodo version V1, 2019-11-08,
  [doi:10.5281/zenodo.3533196](https://doi.org/10.5281/zenodo.3533196)). The engine reads
  them as `$DATASETS_DIR/2011/{A,L,Y,B}_v4.npy`. The Zenodo record ships only `_v4` files,
  and `v4` is the file suffix, not the dataset version. The matrices are float64.

v3.3.sm is the monetary product-by-product EXIOBASE v3.3 with materials produced by
secondary technologies (recycling industries) represented explicitly.

```sh
# the command data/results.json records, verbatim
uv run python pipeline/precompute.py --run --engine "$ENGINE_DIR" --engine-pr https://github.com/CMLPlatform/ramascene/pull/74 --data "$DATASETS_DIR" --out data/results.json --out-regions data/regions.json --out-flows data/flows.json --out-embodied data/embodied.parquet
# subsets: --scenarios named|grid, --limit N
```

Terms used below. The tables are product by product.

- `A` holds the technical coefficients: the input of each product per unit of
  output of each product.
- `L = (I − A)⁻¹` is the Leontief inverse.
- `Y` is final demand: what households, governments and investment buy.
- `B` holds the extensions: each indicator per unit of output.

A scenario changes entries of `A` (a technical-coefficient scenario) or of `Y`
(a final-demand scenario). The Woodbury update recomputes `L` for a small
change to `A` without solving the whole system again ([Solver](#solver)).

## The shipped run

The shipped files come from engine commit `d9113ca9ad38bc29d2a96392dabf74d70abf830e`
(clean tree) and the EXIOBASE v3.3.sm arrays above. `data/run-log.md` logs that run, and
`data/precompute-time.txt` holds its `/usr/bin/time -v` output (2026-11-01):

- 155 scenarios, with the embodied flows;
- 1 min 59 s wall time and 1.64 GB (1.53 GiB) maximum RSS;
- run under `nice -n 10`, with BLAS capped at 8 threads on a 32-core machine.

That commit is the head of branch `split/3-performance` of the fork
<https://github.com/simonvanlierde/ramascene>, which is pull request
[#74](https://github.com/CMLPlatform/ramascene/pull/74). The 153 scenarios that the previous run (2026-10-14) also had kept every value
exactly (`pipeline/compare_data.py`, identical values).

Each file's `provenance` block records the engine commit, the dataset
checksums, the command and the run time. The blocks are identical apart from
each file's own run timings and peak memory, and the Parquet footer carries
the same one. They also record the engine repository, branch and commit
(`provenance.engine`, with `label` such as `split/3-performance @ d9113ca`,
and `pull_request` when `--engine-pr` is given). The files are published, so
no local path or credential goes in: the repository URL loses any user name
or token, and the command shows the dataset directory as `"$DATASETS_DIR"`,
an absolute engine path as `"$ENGINE_DIR"`, and any other absolute path
relative to the repository, or as `"$OUT_DIR"/name` outside it.

The outputs are written under temporary names beside them and replace the old
files only once all are written, so a failed write leaves the previous run whole.

`--engine` must be the top of a git checkout with a commit. The script refuses
anything else, so no output can claim `exiobase-v3` without naming its engine.
If the checkout's commit or dirty state changes during the run, the script
writes nothing.

## Solver

`pipeline/precompute.py` calls `Modelling` as `tasks.execute_calc` does and passes no
solver, so the engine picks one:

- When at most 2,000 rows of `A` change and the result passes the engine's
  residual check (`‖x − A x − y‖ ≤ 1e-9 ‖y‖` for `y = 1`), `Modelling` returns
  a `LowRankLeontief`: a Woodbury update of the stored `L`, with no
  factorization.
- Otherwise it returns a `LeontiefSolve`, which factorizes `(I − A)` once and
  solves from those factors.

Each run records the class of the `L` the engine returned (`runs.<id>.solver`),
and `provenance.run.solvers` counts them. In the shipped run, all 153
technical-coefficient scenarios and the control took the Woodbury update, and
the two final-demand scenarios used the stored `L`. No run factorized `(I − A)`.

## Memory

`--run` is required because each technical-coefficient scenario works on a
dense 9800 × 9800 matrix. In the shipped run that took about 1.64 GB
(1.53 GiB) at peak per worker. The engine memory-maps `L` and maps `A`
copy-on-write, so much of that peak is file pages that the workers share
through the page cache, which each worker's RSS still counts. Each scenario
runs in a fresh worker process (`pipeline/precompute.py --worker`, one at a time). Its
wall time and peak RSS (`ru_maxrss`) are that process's own.

## Checks

Before any solve, the script checks that the engine reproduces the four Octave
reference files shipped with RaMa-Scene (routes two and four; value added and
GHG). It stops if it does not. It then runs the baseline, each scenario, and a
0% control through the modified-A path. With the shipped engine the control is a
Woodbury update with a zero change. That returns the stored `L` exactly, so the
control does not exercise the factorization path.

A failure at run level writes nothing. That covers a failed Octave check, a
baseline that does not match the region check below, a leaky control (one
that does not reproduce the baseline), or no scenario left. Every scenario is
held to:

- every value is finite;
- each region's value matches `B_i ∘ (L · ΣY)`, computed outside the engine's `Analyze`
  step and summed over that region's countries (relative 1e-9). It uses the `L` the engine
  returned for that scenario (the `LowRankLeontief` or `LeontiefSolve` of
  [Solver](#solver)) or, for final-demand scenarios and the baseline, the stored `L`. So it
  checks the aggregation, not the inverse. The pymrio route in the
  [cross-engine comparison](../brightway-check/README.md#scenarios) inverts each changed
  economy itself;
- the control reproduces the baseline (relative 1e-9);
- every scenario moves at least one indicator total by more than
  relative 1e-9, and no cut raises an indicator total. The rise check applies
  only to indicators whose `B` row and `ΣY` have no negative entries. For other
  indicators the script skips it with a warning and records that.

A scenario that fails is recorded under `failed` with its reason. It does not
appear in `results` or on the page, and the record keeps it visible. Output that passes
is marked `data_kind: exiobase-v3`. Beside the JSON, the script writes
`data/run-log.md`: engine, date, Octave reference count, per-scenario wall
time, peak RSS and check outcome.

## Compare two runs

`uv run python pipeline/compare_data.py OLD_DATA_DIR NEW_DATA_DIR` compares two runs
value by value (every number in the three JSON files and in `embodied.parquet`,
cell by cell, except provenance, run timings and check residuals; relative 1e-12
by default).

Against an earlier, unpublished run, no value differed by more than relative 1e-9.

## Embodied flows

`data/embodied.parquet` (`--out-embodied`) holds, for the baseline and every
published scenario, the flows embodied in final demand: what each producer
country releases, per section, for the final demand of each consumer country.
A flow is `B_i ∘ (L · Y)` summed over the products of one section, with one
column of `Y` per consumer country. Sections are the 15 level-2 product
aggregates of the engine database. Each scenario's flows come from its own `Y`
and `L`, in the same worker as its other results.

At 52.1 MB the file stays out of git. It is the `embodied.parquet` asset of the
[`data-2011-r2`](https://github.com/simonvanlierde/ramascene-explorer/releases/tag/data-2011-r2)
release, pinned by `data/embodied.sha256`. `data.yml` publishes it to the data host, and
every deploy checks that it is there ([publishing.md](publishing.md#publish-the-data)).
[develop.md](develop.md#view) shows how to download it.

The file is long format, one row group per run: `run`, `indicator` (global
id), `producer`, `section`, `consumer` (0-based, in engine order) and `value`.
The baseline row group holds absolute values. Every other row group holds the
change, scenario minus baseline. A cell that is exactly 0 is left out, so a
missing row means no flow or no change. The values are float32 with
byte-stream-split encoding and snappy compression, so a browser can read the
footer and one run over HTTP range requests (about 0.33 MB per run, of 52.1
MB). The footer's `ramascene` key holds JSON: country and section names, the
world-region aggregates, units, the run ids in row-group order, the checks and
the same provenance as the other files.

`results.json` records the file under `provenance.embodied`: its name, size in
bytes and SHA-256, taken after the Parquet file is written. The page passes the
size to its Parquet reader, which can then read the footer straight away
instead of first sending a HEAD request to learn the size. The footer itself
does not carry this record. `pipeline/compare_data.py` skips it with the rest of the
provenance. `tests/make_fixture_embodied.py` writes the same record for
`tests/fixture-embodied.parquet` into `tests/fixture.json`, and
`tests/test_embodied.py` checks that both records match their files.

Nothing is written unless:

- for every run, the flows summed by producer and world-region aggregate match
  that run's values in `results.json`, and so do the world totals (relative
  1e-9);
- for the baseline and the five named scenarios (the three
  [original interventions](scenarios.md#the-original-interventions), `coal-power-china` and
  `construction-demand-europe`; `--scenarios named` runs them), the flows summed by
  producer country match the engine's 49-region values (relative 1e-9);
- the float32 values sum to within relative 1e-6 of the float64 ones, per
  producer and in total, relative to the run's total or total change. The
  page shows three significant digits.

Cells that rise in a scenario are counted and recorded, not refused. In the
shipped run none rose, the largest difference in the first two checks was
9.2e-16, and the float32 error was 2.6e-8.

## Detail files (sidecars)

The precompute writes and checks two detail files:

- `data/regions.json` (`--out-regions`): the 49-region values of the baseline
  and the five named scenarios. They match the region check's B·L·ΣY (relative 1e-9).
- `data/flows.json` (`--out-flows`): each named scenario's change by
  sector and region, 15 × 49 cells. The sectors sum to each region and the
  flows to the total (relative 1e-12).

The page does not read them. The embodied flows hold the same breakdowns for
every run, and the precompute checks them against these files.
