"""Recompute a published scenario's world totals from the browser store and compare them with data/results.json.

    just reproduce coal-power-china

Runs the scenario's steps from data/results.json through numpy_engine.py on the store in BROWSER_ENGINE_DATA.
Without that variable it reads data/browser-engine, and fetches the store there first if it is
missing (803 MB). For each indicator, prints the recomputed world change, its share of the baseline,
and the published change from data/results.json. Totals differ only by the store's float32
rounding (at most 5.5e-9 relative; see tests/test_numpy_engine.py), so changes agree to about six
significant digits.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy_engine as ne

ROOT = Path(__file__).resolve().parent.parent
# The units the page shows (docs/page.md, "Units and calculation checks").
SCALE = {"kg CO2 eq": (1e9, "Mt CO2-eq"), "1000 p": (1.0, "thousand people"), "kt": (1e3, "Mt")}


def published(results: dict, scenario: str) -> dict:
    """The published scenario with this id."""
    for s in results["scenarios"]:
        if s["id"] == scenario and scenario != "baseline":
            return s
    raise ValueError(f"no published scenario {scenario!r}; data/results.json lists their ids under scenarios")


def world_changes(store: ne.Store, results: dict, scenario: str) -> list[dict]:
    """Per indicator: the world baseline, the recomputed change and the published change, in the data's units."""
    steps = published(results, scenario)["model_details"]
    meta = store.meta
    shape = (len(meta["indicators"]), -1)
    baseline = store.baseline.reshape(shape).sum(axis=1)
    changed = ne.scenario_flows(store, steps).reshape(shape).sum(axis=1)
    named = {i["id"]: i for i in results["indicators"]}
    totals = results["results"]
    return [
        {
            **named[i],
            "baseline": float(baseline[k]),
            "change": float(changed[k] - baseline[k]),
            "published": sum(totals[scenario][str(i)].values()) - sum(totals["baseline"][str(i)].values()),
        }
        for k, i in enumerate(meta["indicators"])
    ]


def main(scenario: str) -> None:
    results = json.loads((ROOT / "data/results.json").read_text(encoding="utf-8"))
    try:
        published(results, scenario)
        directory = os.environ.get("BROWSER_ENGINE_DATA")
        if not directory and not (ROOT / "data/browser-engine/manifest-v3.json").exists():
            subprocess.run([ROOT / "scripts/fetch-data.sh", "store"], check=True)  # noqa: S603  fixed argv
        rows = world_changes(ne.Store(directory or ROOT / "data/browser-engine"), results, scenario)
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        sys.exit(f"reproduce: {e}")
    for row in rows:
        scale, unit = SCALE.get(row["unit"], (1.0, row["unit"]))
        print(
            f"{row['name']}: {row['change'] / scale:+,.1f} {unit} ({row['change'] / row['baseline']:+.2%}),"
            f" published {row['published'] / scale:+,.1f}"
        )


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1].startswith("-"):  # noqa: PLR2004
        sys.exit("usage: reproduce.py <scenario id from data/results.json>, such as coal-power-china")
    main(sys.argv[1])
