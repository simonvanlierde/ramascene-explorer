"""compare_data.py: two precompute runs agree value by value, to a relative tolerance."""

import json

import numpy as np
import pytest

import compare_data
import precompute


def doc(scale=1.0, **extra):
    return {
        "scenarios": [{"id": "baseline"}, {"id": "s1"}],
        "results": {
            "baseline": {"5": {"Europe": 2.0 * scale, "Africa": 0.0}},
            "s1": {"5": {"Europe": 1.5, "Africa": -3.0}},
        },
        "provenance": {"generated_at": "any"},
        **extra,
    }


def test_identical_runs_have_zero_difference():
    report = compare_data.compare(doc(), doc())
    assert report == {"values": 4, "max_relative_difference": 0.0, "where": None, "mismatches": []}


def test_the_largest_relative_difference_is_reported_with_its_path():
    report = compare_data.compare(doc(), doc(scale=1 + 3e-13))
    assert report["values"] == 4
    assert report["max_relative_difference"] == pytest.approx(3e-13, rel=1e-3)
    assert report["where"] == "results/baseline/5/Europe"
    assert report["mismatches"] == []


def test_provenance_is_not_compared_but_structure_and_labels_are():
    other = doc()
    other["provenance"]["generated_at"] = "later"
    assert compare_data.compare(doc(), other)["mismatches"] == []
    other["results"]["s1"]["5"]["Asia"] = 1.0
    other["scenarios"][1]["id"] = "s2"
    mismatches = compare_data.compare(doc(), other)["mismatches"]
    assert "scenarios/1/id: 's1' != 's2'" in mismatches
    assert any(m.startswith("results/s1/5: keys differ") for m in mismatches)


def test_flows_lists_are_compared_item_by_item():
    flows = [{"sector": "A", "delta": -1.0, "named": True}, {"sector": "Other", "delta": -0.5, "named": False}]
    other = json.loads(json.dumps(flows))
    other[1]["sector"] = "B"
    report = compare_data.compare({"results": {"s": flows}}, {"results": {"s": other}})
    assert report["values"] == 2
    assert report["mismatches"] == ["results/s/1/sector: 'Other' != 'B'"]
    report = compare_data.compare({"results": {"s": flows}}, {"results": {"s": flows[:1]}})
    assert report["mismatches"] == ["results/s: length 2 != 1"]


def write_embodied(path, change=None, drop=None):
    """Two runs of 2 indicators x 2 producers x 2 sections x 2 consumers, as precompute writes them."""
    flows = {run: np.arange(1.0, 17.0).reshape(2, 2, 2, 2) * (k + 1) for k, run in enumerate(["baseline", "s1"])}
    if change:
        flows["s1"][change] *= 1 + 1e-6
    if drop:
        flows["s1"][drop] = 0
    precompute.write_embodied(path, flows, [5, 3], {"runs": list(flows), "sections": ["A", "B"]})
    return path


def test_embodied_cells_are_compared_one_by_one(tmp_path):
    old = write_embodied(tmp_path / "old.parquet")
    same = compare_data.compare_embodied(old, write_embodied(tmp_path / "same.parquet"))
    assert same == {"values": 32, "max_relative_difference": 0.0, "where": None, "mismatches": []}
    report = compare_data.compare_embodied(old, write_embodied(tmp_path / "new.parquet", change=(1, 0, 1, 1)))
    assert report["where"] == "s1: indicator 3, producer 0, section 1, consumer 1"
    assert report["max_relative_difference"] == pytest.approx(1e-6, rel=0.1)  # float32
    [mismatch] = report["mismatches"]
    assert mismatch.startswith(
        "s1: 1 cells beyond the tolerance, worst s1: indicator 3, producer 0, section 1, consumer 1: 24.0 != 24.0000"
    )
    assert compare_data.compare_embodied(old, tmp_path / "new.parquet", rtol=1e-5)["mismatches"] == []


def test_an_embodied_cell_in_one_file_only_is_a_mismatch(tmp_path):
    old = write_embodied(tmp_path / "old.parquet")
    report = compare_data.compare_embodied(old, write_embodied(tmp_path / "new.parquet", drop=(0, 1, 1, 0)))
    assert report["mismatches"] == ["s1: 1 cells in one file only"]


def test_cli_fails_beyond_the_tolerance(tmp_path, capsys):
    old, new = tmp_path / "old", tmp_path / "new"
    for d, scale in ((old, 1.0), (new, 1 + 1e-9)):
        d.mkdir()
        for name in compare_data.FILES:
            (d / name).write_text(json.dumps(doc(scale)), encoding="utf-8")
        write_embodied(d / compare_data.EMBODIED)
    assert compare_data.main([str(old), str(new)]) == 1
    assert compare_data.main([str(old), str(new), "--rtol", "1e-8"]) == 0
    out = capsys.readouterr().out
    assert "results.json: 4 values" in out and "flows.json" in out
    assert "embodied.parquet: 32 values" in out
