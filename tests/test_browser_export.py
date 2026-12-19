"""The browser store keeps float32 values, row order and the reader's shard layout."""

import hashlib
import json
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import numpy as np
import pytest
import zarr

import export_browser
from export_browser import catalog, export, flow_totals, store_hash, verify_arrays, write_array


def test_array_round_trips_through_zarr_and_keeps_row_order(tmp_path):
    matrix = np.random.default_rng(42).normal(size=(400, 5))
    matrix[1] = 0
    matrix[0, :3] = [-0.0, 1e-30, 1e30]
    info = write_array(tmp_path, "A", matrix)
    assert info["shape"] == [400, 5]
    assert info["shard_rows"] == 200
    assert info["chunk_rows"] == 1
    shards = [tmp_path / "A" / "c" / str(i) / "0" for i in range(2)]
    assert info["shard_bytes"] == [p.stat().st_size for p in shards]
    got = np.asarray(zarr.open_array(tmp_path / "A", mode="r")[:])
    np.testing.assert_array_equal(got.view(np.uint32), matrix.astype(np.float32).view(np.uint32))
    # the index at the end of each shard: offsets rise with the row, the zero row is empty
    index = np.frombuffer(shards[0].read_bytes()[-16 * 200 :], "<u8").reshape(200, 2)
    assert (index[1] == 2**64 - 1).all()
    offsets = np.delete(index[:, 0], 1)
    assert (np.diff(offsets.astype(np.int64)) > 0).all()
    # chunk_bytes is the mean stored chunk, without the 16-byte index entry each chunk has
    stored = [np.frombuffer(p.read_bytes()[-16 * 200 :], "<u8").reshape(200, 2)[:, 1] for p in shards]
    assert info["chunk_bytes"] == sum(int(s[s != 2**64 - 1].sum()) for s in stored) / 400


def test_country_chunks_and_whole_shards(tmp_path):
    matrix = np.arange(400 * 3, dtype=float).reshape(400, 3)
    info = write_array(tmp_path, "X", matrix, chunk_rows=200, shard_rows=400)
    assert len(info["shard_bytes"]) == 1
    np.testing.assert_array_equal(zarr.open_array(tmp_path / "X", mode="r")[:], matrix)
    with pytest.raises(ValueError, match="whole shards"):
        write_array(tmp_path, "Y", matrix[:300])


def test_array_refuses_an_all_zero_shard(tmp_path):
    with pytest.raises(ValueError, match="all-zero shards"):
        write_array(tmp_path, "Z", np.array([[1.0, 2], [3, 4], [0, 0], [0, 0]]), shard_rows=2)


def test_array_refuses_nonfinite_and_float32_overflow(tmp_path):
    with pytest.raises(ValueError, match="non-finite"):
        write_array(tmp_path, "A", np.full((200, 1), np.inf))
    with pytest.raises(ValueError, match="overflows float32"):
        write_array(tmp_path, "B", np.full((200, 1), 1e300))


def test_flow_totals_reproduce_the_grouped_flows():
    rng = np.random.default_rng(7)
    products, countries = 4, 2
    sections = [[0, 2], [1, 3]]
    B = rng.random((2, products * countries))
    L = rng.random((products * countries, products * countries))
    Y = rng.random((products * countries, countries))
    H = flow_totals(B, L, sections)
    assert H.shape == (8, 2 * countries * len(sections))
    X = L @ Y
    want = np.empty((2, countries, len(sections), countries))
    for i in range(2):
        E = (B[i][:, None] * X).reshape(countries, products, countries)
        for s, leaves in enumerate(sections):
            want[i, :, s, :] = E[:, leaves, :].sum(axis=1)
    np.testing.assert_allclose((H.T @ Y).reshape(want.shape), want, rtol=1e-13)


def test_store_hash_covers_paths_and_contents(tmp_path):
    (tmp_path / "a").write_bytes(b"1")
    first = store_hash(tmp_path)
    (tmp_path / "a").write_bytes(b"2")
    second = store_hash(tmp_path)
    (tmp_path / "a").rename(tmp_path / "b")
    assert len({first, second, store_hash(tmp_path)}) == 3


def test_export_refuses_arrays_from_another_vintage(tmp_path):
    year = tmp_path / "2011"
    year.mkdir()
    values = b"EXIOBASE fixture"
    (year / "A_v4.npy").write_bytes(values)
    verify_arrays(tmp_path, {"A": hashlib.sha256(values).hexdigest()})
    with pytest.raises(ValueError, match="A does not match the published EXIOBASE arrays"):
        verify_arrays(tmp_path, {"A": "0" * 64})


@pytest.mark.parametrize("manifest", ["manifest.json", "manifest-v2.json", "manifest-v3.json"])
def test_export_refuses_an_existing_manifest_before_reading_sources(tmp_path, manifest):
    (tmp_path / manifest).write_text("{}")
    with pytest.raises(ValueError, match="already has a manifest"):
        export(tmp_path / "absent-data", tmp_path / "absent-db", tmp_path)


def test_export_finds_the_published_results_from_the_pipeline_folder(tmp_path):
    # results.json sits in the repository's data/, one level above pipeline/; past it,
    # the export goes on to the EXIOBASE arrays, which are absent here
    with pytest.raises(FileNotFoundError, match=r"A_v4\.npy"):
        export(tmp_path / "absent-data", tmp_path / "absent-db", tmp_path)


def test_same_arrays_give_the_same_bytes_at_any_time(tmp_path, monkeypatch):
    # gzip writes the build time into each member's header unless told otherwise
    matrix = np.random.default_rng(7).normal(size=(200, 3))
    write_array(tmp_path / "first", "A", matrix)
    monkeypatch.setattr(time, "time", lambda: 2_000_000_000.0)
    write_array(tmp_path / "second", "A", matrix)
    shard = Path("A") / "c" / "0" / "0"
    assert (tmp_path / "first" / shard).read_bytes() == (tmp_path / "second" / shard).read_bytes()


def write_db(path):
    """The engine database's three catalogue tables, as RaMa-Scene's db.sqlite3 lays them out."""
    rows = {
        # LEAF local_id counts from 1; an aggregate's leaf_children_local from 0
        "product": [
            (1, "Total", "TOTAL", 1, "0#1#2#3"),
            (2, "Section A", "AGG", 1, "0#2"),
            (3, "Section B", "AGG", 2, "1#3"),
            (4, "Wheat", "LEAF", 1, "None"),
            (5, "Coal", "LEAF", 2, "None"),
            (6, "Rice", "LEAF", 3, "None"),
            (7, "Steel", "LEAF", 4, "None"),
        ],
        "country": [
            (1, "Total", "TOTAL", 1, "0#1"),
            (2, "Atlantis", "LEAF", 1, "None"),
            (3, "Lemuria", "LEAF", 2, "None"),
        ],
        "modellingproduct": [
            (1, "S: Section A", "AGG", 1, "0#2"),
            (9, "Y: Final Consumption", "FINALCONSUMPTION", 1, "None"),
        ],
    }
    with closing(sqlite3.connect(path)) as con, con:
        for table, values in rows.items():
            con.execute(f"CREATE TABLE ramascene_{table} (global_id, name, identifier, local_id, leaf_children_local)")
            con.executemany(f"INSERT INTO ramascene_{table} VALUES (?, ?, ?, ?, ?)", values)  # noqa: S608
    return path


def test_catalog_maps_leaves_aggregates_and_final_demand_to_rows(tmp_path):
    labels = catalog(write_db(tmp_path / "db.sqlite3"))
    assert labels["products"][:4] == [
        {"id": 1, "name": "Total", "final": False, "leaves": [0, 1, 2, 3]},
        {"id": 2, "name": "Section A", "final": False, "leaves": [0, 2]},
        {"id": 3, "name": "Section B", "final": False, "leaves": [1, 3]},
        {"id": 4, "name": "Wheat", "final": False, "leaves": [0]},
    ]
    assert [p["leaves"] for p in labels["products"][4:]] == [[1], [2], [3]]
    assert labels["regions"][1:] == [
        {"id": 2, "name": "Atlantis", "final": False, "leaves": [0]},
        {"id": 3, "name": "Lemuria", "final": False, "leaves": [1]},
    ]
    assert labels["consumers"] == [
        {"id": 1, "name": "S: Section A", "final": False, "leaves": [0, 2]},
        {"id": 9, "name": "Y: Final Consumption", "final": True, "leaves": [0]},
    ]


@pytest.fixture
def tiny_export(tmp_path, monkeypatch):
    """export() over 4 products x 2 countries, 2 stressors, with results.json naming their hashes."""
    products, countries = 4, 2
    n = products * countries
    rng = np.random.default_rng(3)
    A = rng.random((n, n)) * 0.05
    arrays = {"A": A, "L": np.linalg.inv(np.eye(n) - A), "Y": 1 + rng.random((n, countries)), "B": rng.random((2, n))}
    data = tmp_path / "data"
    (data / "2011").mkdir(parents=True)
    hashes = {}
    for name, values in arrays.items():
        np.save(data / "2011" / f"{name}_v4.npy", values)
        hashes[name] = hashlib.sha256((data / "2011" / f"{name}_v4.npy").read_bytes()).hexdigest()
    results = tmp_path / "results.json"
    results.write_text(json.dumps({"provenance": {"dataset": {"sha256": hashes}}}), encoding="utf-8")
    for name, value in {
        "RESULTS": results,
        "PRODUCTS": products,
        "COUNTRIES": countries,
        "STRESSORS": 2,
        "SHARD_ROWS": products,
        "CHUNK_ROWS": {"X": products, "Y": products},
        "SECTORS": [2, 3],
        "INDICATORS": [2, 1],
    }.items():
        monkeypatch.setattr(export_browser, name, value)
    return data, write_db(tmp_path / "db.sqlite3"), tmp_path / "out", arrays


def test_export_writes_the_arrays_and_flows_the_manifest_names(tiny_export):
    data, db, out, arrays = tiny_export
    meta = export(data, db, out)
    assert json.loads((out / "manifest-v3.json").read_text(encoding="utf-8")) == meta
    assert (meta["products"], meta["countries"], meta["indicators"]) == (4, 2, [2, 1])
    assert [s["id"] for s in meta["sections"]] == [2, 3]
    store = out / f"store-{meta['store']}"
    assert store_hash(store) == meta["store"]
    L, Y, B = arrays["L"], arrays["Y"], arrays["B"]
    for name, want in {"A": arrays["A"], "L": L, "LC": L.T, "X": L @ Y, "Y": Y}.items():
        got = zarr.open_array(store / name, mode="r")[:]
        np.testing.assert_array_equal(got, want.astype(np.float32), err_msg=name)
    # the flows the page draws, by indicator, producer, section and consumer, from the float32 store
    H = np.asarray(zarr.open_array(store / "H", mode="r")[:], dtype=float)
    X = L @ Y
    want = np.empty((2, 2, 2, 2))
    for k, i in enumerate([2, 1]):
        E = (B[i - 1][:, None] * X).reshape(2, 4, 2)
        want[k, :, 0], want[k, :, 1] = E[:, [0, 2]].sum(axis=1), E[:, [1, 3]].sum(axis=1)
    np.testing.assert_allclose((H.T @ Y).reshape(want.shape), want, rtol=1e-6)
    np.testing.assert_allclose(meta["baseline_flows"], want.ravel(), rtol=1e-13)


def test_export_refuses_flow_totals_that_miss_the_baseline(tiny_export, monkeypatch):
    data, db, out, _ = tiny_export
    monkeypatch.setattr(export_browser, "flow_totals", lambda *a: flow_totals(*a) * (1 + 1e-6))
    with pytest.raises(ValueError, match="flow totals do not reproduce the baseline"):
        export(data, db, out)
    assert not out.exists()
