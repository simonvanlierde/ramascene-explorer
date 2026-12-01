# Task runner: https://just.systems. `just` lists the recipes. CI runs `just py`, `just page`
# and `just rust` as written (ci.yml); `test` and `e2e` are local only.

# The browser store for the parity tests, when it is here (`just data store`). Empty
# otherwise, so those tests skip.
export BROWSER_ENGINE_DATA := env("BROWSER_ENGINE_DATA", if path_exists("data/browser-engine") == "true" { "data/browser-engine" } else { "" })

# List the recipes.
default:
    @just --list

# Everything CI checks except the browser tests (`just e2e`). Needs `just engine` and `just data`.
check: hooks py page rust

# The quick tests: the Python pipeline and the page logic, without lint or the Rust kernel.
test:
    uv run pytest
    pnpm test

# Every git hook over the whole repo, as hygiene.yml runs them (ruff and the formatters).
hooks:
    prek run -a

# ci.yml's precompute job: types, tests over the coverage floor, the README table against its results.
py:
    uv run ty check
    # the page job runs the store tests, with the store fetched
    uv run pytest --cov=precompute --cov=compare_data --cov=numpy_engine --cov=ask -m "not store"
    uv run python brightway-check/table.py --check

# ci.yml's page job: lint and format, the page logic over the coverage floor, the browser store against Brightway, the numpy engine and its Python API.
page:
    pnpm exec biome ci .
    pnpm test
    [ -z "$BROWSER_ENGINE_DATA" ] || node brightway-check/browser_check.js "$BROWSER_ENGINE_DATA"
    [ -z "$BROWSER_ENGINE_DATA" ] || uv run pytest tests/test_numpy_engine.py tests/test_ask.py

# ci.yml's engine job: the Rust kernel, linted for wasm32 too, where its JavaScript exports compile. Needs cargo-nextest and cargo-deny.
[working-directory('engine')]
rust:
    cargo fmt --check
    cargo clippy --locked --target wasm32-unknown-unknown --all-targets -- -D warnings
    cargo clippy --locked --features threads --all-targets -- -D warnings
    RAYON_NUM_THREADS=4 cargo nextest run --locked --features threads
    cargo deny check

# Build the WebAssembly kernel into engine/pkg and engine/pkg-threads (docs/develop.md#view).
engine:
    pnpm engine

# Fetch and check the release data: embodied, store or all (scripts/fetch-data.sh).
data what="all":
    scripts/fetch-data.sh {{ quote(what) }}

# Recompute a published scenario's world totals from the browser store, fetched first if missing (an 803 MB download).
reproduce scenario="coal-power-china":
    [ -e "${BROWSER_ENGINE_DATA:-data/browser-engine}/manifest-v3.json" ] || scripts/fetch-data.sh store
    uv run python pipeline/reproduce.py {{ quote(scenario) }}

# Build the page and run the browser tests; extra arguments reach Playwright (`just e2e --project=light`).
e2e *args:
    pnpm build
    pnpm exec playwright test {{ args }}
