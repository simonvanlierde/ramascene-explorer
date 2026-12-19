"""Compare two precompute runs value by value: results, regions, flows and embodied flows.

    uv run python pipeline/compare_data.py OLD_DATA_DIR NEW_DATA_DIR [--rtol 1e-12]

Every number under every key but provenance, runs and checks (timings, and
check residuals that are float noise by design) must agree to the relative
tolerance, |a - b| <= rtol * max(|a|, |b|); keys, list lengths and every
non-number (ids, labels, sector and region names) must be equal. In
embodied.parquet the footer metadata is compared the same way, and each run's
cells by indicator, producer, section and consumer; a cell stored in one file
only (the other left it out as exactly 0) is a mismatch. Exits 1 on any mismatch.
"""

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq

FILES = ["results.json", "regions.json", "flows.json"]
EMBODIED = "embodied.parquet"
SKIPPED = {"provenance", "runs", "checks"}
# the int8 cell columns, packed into one int64 key, base 256
CELL = ("indicator", "producer", "section", "consumer")


def compare(old, new, rtol=1e-12):
    report: dict[str, Any] = {"values": 0, "max_relative_difference": 0.0, "where": None, "mismatches": []}

    def walk(a, b, path):
        where = "/".join(path)
        if isinstance(a, dict) and isinstance(b, dict):
            if a.keys() != b.keys():
                report["mismatches"].append(f"{where}: keys differ, {sorted(a.keys() ^ b.keys())}")
            for k in a.keys() & b.keys():
                walk(a[k], b[k], [*path, str(k)])
        elif isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                report["mismatches"].append(f"{where}: length {len(a)} != {len(b)}")
            for i, (x, y) in enumerate(zip(a, b, strict=False)):
                walk(x, y, [*path, str(i)])
        elif all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in (a, b)):
            report["values"] += 1
            scale = max(abs(a), abs(b))
            rel = abs(a - b) / scale if scale else 0.0
            if rel > report["max_relative_difference"]:
                report["max_relative_difference"], report["where"] = rel, where
            if rel > rtol:
                report["mismatches"].append(f"{where}: {a!r} != {b!r} (relative {rel:.3e})")
        elif a != b:
            report["mismatches"].append(f"{where}: {a!r} != {b!r}")

    walk({k: v for k, v in old.items() if k not in SKIPPED}, {k: v for k, v in new.items() if k not in SKIPPED}, [])
    return report


def compare_embodied(old_path, new_path, rtol=1e-12):
    """compare() over the Parquet footers, then every run's cells; one mismatch line per run that differs."""
    files = [pq.ParquetFile(p) for p in (old_path, new_path)]
    footers = [json.loads(f.metadata.metadata[b"ramascene"]) for f in files]
    report = compare(*footers, rtol)
    runs = footers[0]["runs"]
    if runs != footers[1]["runs"]:
        report["mismatches"].append(f"runs: {runs} != {footers[1]['runs']}")
        return report

    def where(run, key):
        parts = []
        for column in reversed(CELL):
            key, part = divmod(int(key), 256)
            parts.append(f"{column} {part}")
        return f"{run}: {', '.join(reversed(parts))}"

    for i, run in enumerate(runs):
        (old_keys, old), (new_keys, new) = (
            (
                np.sum([t.column(c).to_numpy().astype(np.int64) << 8 * (3 - k) for k, c in enumerate(CELL)], axis=0),
                t.column("value").to_numpy().astype(float),
            )
            for t in (f.read_row_group(i, columns=[*CELL, "value"]) for f in files)
        )
        if one_side := np.setxor1d(old_keys, new_keys).size:
            report["mismatches"].append(f"{run}: {one_side} cells in one file only")
        keys, a, b = np.intersect1d(old_keys, new_keys, assume_unique=True, return_indices=True)
        a, b = old[a], new[b]
        scale = np.maximum(np.abs(a), np.abs(b))
        rel = np.divide(np.abs(a - b), scale, out=np.zeros_like(scale), where=scale > 0)
        report["values"] += rel.size
        if not rel.size:
            continue
        worst = int(np.argmax(rel))
        if rel[worst] > report["max_relative_difference"]:
            report["max_relative_difference"], report["where"] = float(rel[worst]), where(run, keys[worst])
        if (beyond := int((rel > rtol).sum())) > 0:
            report["mismatches"].append(
                f"{run}: {beyond} cells beyond the tolerance, worst {where(run, keys[worst])}: "
                f"{float(a[worst])!r} != {float(b[worst])!r} (relative {rel[worst]:.3e})"
            )
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("old", type=Path)
    parser.add_argument("new", type=Path)
    parser.add_argument("--rtol", type=float, default=1e-12)
    args = parser.parse_args(argv)
    failed = False
    for name in [*FILES, EMBODIED]:
        if name == EMBODIED:
            r = compare_embodied(args.old / name, args.new / name, args.rtol)
        else:
            old, new = (json.loads((d / name).read_text(encoding="utf-8")) for d in (args.old, args.new))
            r = compare(old, new, args.rtol)
        print(
            f"{name}: {r['values']} values, max relative difference {r['max_relative_difference']:.3e}"
            f" at {r['where']}, {len(r['mismatches'])} mismatches beyond {args.rtol:g}"
        )
        for m in r["mismatches"][:20]:
            print(f"  {m}")
        failed |= bool(r["mismatches"])
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
