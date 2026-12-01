import json
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import numpy_engine as ne  # noqa: E402
import reproduce  # noqa: E402

STORE = os.environ.get("BROWSER_ENGINE_DATA")
RESULTS = json.loads((ROOT / "data/results.json").read_text(encoding="utf-8"))


def test_an_unknown_scenario_names_the_published_ones():
    with pytest.raises(ValueError, match=r"no published scenario 'nope'; choose one of: .*coal-power-china"):
        # the name is checked before the store is read, so no store is needed
        reproduce.world_changes(None, RESULTS, "nope")  # ty: ignore[invalid-argument-type]


# as test_numpy_engine.py: with CI set, a missing store fails instead of skipping
@pytest.mark.store
@pytest.mark.skipif(
    not STORE and not os.environ.get("CI"),
    reason="set BROWSER_ENGINE_DATA to the browser store (docs/browser-engine.md)",
)
def test_the_readme_figure_comes_back_from_the_store():
    assert STORE, "BROWSER_ENGINE_DATA is not set; fetch the browser store, see docs/browser-engine.md"
    rows = {r["id"]: r for r in reproduce.world_changes(ne.Store(STORE), RESULTS, "coal-power-china")}
    for row in rows.values():
        # the totals agree to the store's float32 floor (5.5e-9); their difference loses some of that
        assert row["baseline"] + row["change"] == pytest.approx(row["baseline"] + row["published"], rel=1e-8)
        assert row["change"] == pytest.approx(row["published"], rel=1e-6)
    # README.md, "Try it": world greenhouse-gas emissions fall by 735 Mt CO2-eq (1.9%)
    assert round(rows[5]["change"] / 1e9) == -735
    assert round(rows[5]["change"] / rows[5]["baseline"] * 100, 1) == -1.9
