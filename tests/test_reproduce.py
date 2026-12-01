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
    with pytest.raises(ValueError, match=r"no published scenario 'nope'; data/results\.json lists"):
        reproduce.published(RESULTS, "nope")
    with pytest.raises(ValueError, match="no published scenario 'baseline'"):
        reproduce.published(RESULTS, "baseline")


def test_an_unknown_scenario_exits_before_any_download(monkeypatch):
    monkeypatch.delenv("BROWSER_ENGINE_DATA", raising=False)
    monkeypatch.setattr(reproduce.subprocess, "run", lambda *a, **k: pytest.fail("fetched the store"))
    with pytest.raises(SystemExit, match="reproduce: no published scenario 'coal-power-chna'"):
        reproduce.main("coal-power-chna")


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


@pytest.mark.store
@pytest.mark.skipif(
    not STORE and not os.environ.get("CI"),
    reason="set BROWSER_ENGINE_DATA to the browser store (docs/browser-engine.md)",
)
def test_prints_the_figures_the_docs_quote(capsys):
    assert STORE, "BROWSER_ENGINE_DATA is not set; fetch the browser store, see docs/browser-engine.md"
    reproduce.main("coal-power-china")
    out = capsys.readouterr().out
    # README.md and docs/browser-engine.md quote this line
    assert "GHG emissions: Total: -734.6 Mt CO2-eq (-1.91%), published -734.6" in out
    assert "Domestic Extraction Used - Metal Ores - Total: -5.8 Mt" in out
