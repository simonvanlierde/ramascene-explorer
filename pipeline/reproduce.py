"""Recompute a published scenario's world totals from the browser store and compare them with data/results.json.

    just reproduce coal-power-china

Runs the scenario's steps from data/results.json through numpy_engine.py on the store in BROWSER_ENGINE_DATA
(default data/browser-engine). For each indicator, prints the recomputed world change, its share of the
baseline, and the published change from data/results.json. Totals differ only by the store's float32
rounding (at most 5.5e-9 relative; see tests/test_numpy_engine.py), so changes agree to about seven
significant digits.
"""

import json
import os
import sys
from pathlib import Path

import numpy_engine as ne

ROOT = Path(__file__).resolve().parent.parent
# Print kg CO2 eq in Mt to match the page; keep the other units as stored.
SCALE = {"kg CO2 eq": (1e9, "Mt CO2-eq"), "1000 p": (1.0, "thousand people"), "kt": (1.0, "kt")}


def world_changes(store: ne.Store, results: dict, scenario: str) -> list[dict]:
    """Per indicator: the world baseline, the recomputed change and the published change, in the data's units."""
    found = [s for s in results["scenarios"] if s["id"] == scenario]
    if not found:
        ids = ", ".join(s["id"] for s in results["scenarios"] if s["id"] != "baseline")
        raise ValueError(f"no published scenario {scenario!r}; choose one of: {ids}")
    meta = store.meta
    shape = (len(meta["indicators"]), -1)
    baseline = store.baseline.reshape(shape).sum(axis=1)
    changed = ne.scenario_flows(store, found[0]["model_details"]).reshape(shape).sum(axis=1)
    named = {i["id"]: i for i in results["indicators"]}
    published = results["results"]
    return [
        {
            **named[i],
            "baseline": float(baseline[k]),
            "change": float(changed[k] - baseline[k]),
            "published": sum(published[scenario][str(i)].values()) - sum(published["baseline"][str(i)].values()),
        }
        for k, i in enumerate(meta["indicators"])
    ]


def main(scenario: str = "coal-power-china") -> None:
    results = json.loads((ROOT / "data/results.json").read_text(encoding="utf-8"))
    store = ne.Store(os.environ.get("BROWSER_ENGINE_DATA") or ROOT / "data/browser-engine")
    try:
        rows = world_changes(store, results, scenario)
    except ValueError as e:
        sys.exit(f"reproduce: {e}")
    for row in rows:
        scale, unit = SCALE.get(row["unit"], (1.0, row["unit"]))
        print(
            f"{row['name']}: {row['change'] / scale:+,.1f} {unit} ({row['change'] / row['baseline']:+.2%}),"
            f" published {row['published'] / scale:+,.1f}"
        )


if __name__ == "__main__":
    main(*sys.argv[1:])
