"""brightway-check/scenario_check.py: the worst difference of a route's totals to the published results."""

import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "brightway-check"))
import scenario_check  # ty: ignore[import-not-found]

PUBLISHED = {"5": {"Europe": 2.0, "Asia": -4.0}}


def test_the_worst_difference_names_its_scenario_region_and_indicator():
    got = {(5, "Europe"): 2.0, (5, "Asia"): -4.4}
    worst, where = scenario_check.worst_of("coal-power-china", got, PUBLISHED)
    assert worst == pytest.approx(0.1)
    assert where == "coal-power-china: Asia, indicator 5"


@pytest.mark.parametrize("value", [math.nan, math.inf])
def test_a_total_that_is_not_finite_is_refused_with_its_scenario(value):
    with pytest.raises(ValueError, match="coal-power-china: Asia, indicator 5"):
        scenario_check.worst_of("coal-power-china", {(5, "Europe"): 2.5, (5, "Asia"): value}, PUBLISHED)
