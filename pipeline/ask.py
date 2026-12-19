"""The page's what-if contract in Python: catalogue names in, the numpy engine's numbers out.

    store = numpy_engine.Store("data/browser-engine")
    find_names(store, "products", "motor vehicles")
    run_whatif(store, [{"product": "Motor vehicles, trailers and semi-trailers", "origin_region": "Europe",
                        "consumed_by": ["Y: Final Consumption"], "consumed_region": "Europe",
                        "change_percent": -20}])

The same names, checks and messages as the Ask panel and the WebMCP tools (src/lib/ask.js,
src/lib/webmcp.js); tests/ask-cases.json holds the cases both suites run.
"""

from decimal import Decimal
from numbers import Real

import numpy_engine

ALL = "All industries"
# the section consumers (ids 1 to 15) that "All industries" stands for
ALL_IDS = list(range(1, 16))
DETAIL = " (detail)"
MAX_LEVERS = numpy_engine.MAX_STEPS
CHANGE_RANGE = numpy_engine.CHANGE_RANGE
# find_names kinds, as the WebMCP tool names them, to catalogue kinds
KINDS = {"products": "products", "regions": "regions", "industries": "consumers"}


def _shown(name):
    """A name the model chose, cut to 60 characters, as shown in ask.js."""
    text = str(name)
    return f"{text[:59]}…" if len(text) > 60 else text  # noqa: PLR2004


def names_of(catalog):
    """Name to id per catalogue kind, with the page's rule for repeated names (namesOf in ask.js).

    A repeated name with the same leaves as its first entry keeps the first id; one with other leaves
    becomes "<name> (detail)". NOTE: one suffix, so a third differing entry collapses into the second.
    """
    out = {}
    for kind in ("products", "regions", "consumers"):
        ids, leaves = {}, {}
        for item in catalog[kind]:
            name = item["name"]
            if name in leaves and leaves[name] != item.get("leaves"):
                name += DETAIL
            if name not in ids:
                ids[name], leaves[name] = item["id"], item.get("leaves")
        out[kind] = ids
    return out


def find_names(store, kind, query):
    """Names of one kind (products, regions or industries) that contain every word of the query, ignoring case."""
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    cat_kind = KINDS[kind]
    words = str("" if query is None else query).lower().split()
    names = [*names_of(store.meta["catalog"])[cat_kind], *([ALL] if cat_kind == "consumers" else [])]
    return [n for n in names if all(w in n.lower() for w in words)]


def _js(n):
    """String(n) in JavaScript, with its first "-" as the page's minus sign (minus in live.js).

    Number::toString from the shortest round-trip digits, which repr() also gives: positional
    for 1e-6 <= |n| < 1e21, else d.ddde±x. As in live.js, a positive 1e-7 shows as 1e−7.
    """
    n = float(n)
    _, digits, exponent = Decimal(repr(abs(n))).normalize().as_tuple()
    d = "".join(map(str, digits))
    k, point = len(d), int(exponent) + len(d)
    if k <= point <= 21:  # noqa: PLR2004
        text = d + "0" * (point - k)
    elif 0 < point <= 21:  # noqa: PLR2004
        text = f"{d[:point]}.{d[point:]}"
    elif -6 < point <= 0:  # noqa: PLR2004
        text = f"0.{'0' * -point}{d}"
    else:
        text = f"{d[0]}{'.' + d[1:] if k > 1 else ''}e{'+' if point > 0 else '-'}{abs(point - 1)}"
    return (("-" if n < 0 else "") + text).replace("-", "−", 1)


def to_model_details(levers, catalog):
    """The levers as the engine's steps; raises ValueError naming the change, as toModelDetails in ask.js."""
    if not isinstance(levers, list | tuple) or not levers:
        raise ValueError("the answer has no changes to run")
    if len(levers) > MAX_LEVERS:
        raise ValueError(f"the answer has more than {MAX_LEVERS} changes")
    names = names_of(catalog)
    steps = []
    for n, lever in enumerate(levers, 1):
        if not isinstance(lever, dict):
            raise ValueError(f"change {n} is not a change")  # noqa: TRY004  one type for every refusal, as the engine

        def id_of(kind, name, n=n):
            v = names[kind].get(name) if isinstance(name, str) else None
            if v is None:
                raise ValueError(f'change {n}: "{_shown(name)}" is not in the catalogue')
            return v

        low, high = CHANGE_RANGE
        by = lever.get("consumed_by")
        by = by if isinstance(by, list | tuple) else []
        if not by:
            raise ValueError(f"change {n}: no industry given")
        consumers = list(
            dict.fromkeys(i for name in by for i in (ALL_IDS if name == ALL else [id_of("consumers", name)]))
        )
        change = lever.get("change_percent")
        if not isinstance(change, Real) or isinstance(change, bool) or not numpy_engine.finite(change):
            raise ValueError(f"change {n}: the change must be a number (percent)")
        if not low <= change <= high:
            raise ValueError(f"change {n}: {_js(change)}% is outside the allowed {_js(low)} to {high} percent")
        steps.append(
            {
                "product": [id_of("products", lever.get("product"))],
                "originReg": [id_of("regions", lever.get("origin_region"))],
                "consumedBy": consumers,
                "consumedReg": [id_of("regions", lever.get("consumed_region"))],
                "techChange": [change],
            }
        )
    return steps


def lever_text(lever):
    """One lever in plain words, as leverText in ask.js."""
    where = lambda r: "all regions" if r == "Total" else r  # noqa: E731
    change = lever["change_percent"]
    return (
        f"{lever['product']}, made in {where(lever['origin_region'])}, used by {', '.join(lever['consumed_by'])} "
        f"in {where(lever['consumed_region'])}: {'+' if change > 0 else ''}{_js(change)}%"
    )


def run_whatif(store, levers):
    """Runs the levers on the store; the page's result for a browser run (browserResult in browser-results.js).

    Returns `changes` (each lever in words), `model_details` (the engine's steps), `regions` (the 49
    producing countries), `indicators` ([{"id": ...}]), `results` ({"baseline", "scenario"}: indicator id
    to country name to the total of the flows its producers carry, as Details → Method lists them) and
    `flows` ({"baseline", "scenario"}: indicator x producer x section x consumer arrays, float64).
    Raises ValueError with the page's message for a lever the catalogue cannot map or the engine refuses.
    """
    meta = store.meta
    steps = to_model_details(levers, meta["catalog"])
    changes = [lever_text(lever) for lever in levers]
    c = meta["countries"]
    shape = (len(meta["indicators"]), c, len(meta["sections"]), c)
    flows = {
        "baseline": store.baseline.reshape(shape).copy(),
        "scenario": numpy_engine.scenario_flows(store, steps).reshape(shape),
    }
    countries = sorted((r for r in meta["catalog"]["regions"] if len(r["leaves"]) == 1), key=lambda r: r["leaves"][0])

    def totals(f):
        by = f.sum(axis=(2, 3))
        return {
            i: {r["name"]: float(by[k, r["leaves"][0]]) for r in countries} for k, i in enumerate(meta["indicators"])
        }

    return {
        "changes": changes,
        "model_details": steps,
        "regions": [r["name"] for r in countries],
        "indicators": [{"id": i} for i in meta["indicators"]],
        "results": {k: totals(f) for k, f in flows.items()},
        "flows": flows,
    }
