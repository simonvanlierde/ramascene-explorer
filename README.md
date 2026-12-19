# <img src="docs/img/logo.svg" alt="" width="40" align="top"> RaMa-Scene Explorer

[![ci](https://github.com/simonvanlierde/ramascene-explorer/actions/workflows/ci.yml/badge.svg)](https://github.com/simonvanlierde/ramascene-explorer/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/simonvanlierde/ramascene-explorer)](https://github.com/simonvanlierde/ramascene-explorer/releases/latest)
[![licence: MIT](https://img.shields.io/github/license/simonvanlierde/ramascene-explorer)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.23461260.svg)](https://doi.org/10.5281/zenodo.23461260)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/simonvanlierde/ramascene-explorer/badge)](https://scorecard.dev/viewer/?uri=github.com/simonvanlierde/ramascene-explorer)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/16003/badge)](https://www.bestpractices.dev/projects/16003)

Pick a country and follow its consumption back through global supply chains.
The map shows the greenhouse-gas emissions, metal-ore extraction and jobs linked
to what that country bought, at home and abroad. Then change one thing in the
2011 economy and compare the result with the baseline. RaMa-Scene Explorer
covers 49 countries and regions.

**[Open the explorer](https://simonvanlierde.com/ramascene-explorer/)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/explorer-dark.png">
  <img alt="The explorer showing Germany's greenhouse-gas footprint on a globe, with bands to the regions where the emissions are released" src="docs/img/explorer-light.png">
</picture>

## Try it

1. Choose a country. The map shows where emissions, jobs or metal-ore extraction
   happen in the supply chains behind what its households, governments and
   investors buy. Choose World to see every region's total at once.
2. Open **What if…**. In the first scenario, every industry in China uses 20%
   less Chinese coal power per euro of output. World greenhouse-gas emissions
   fall by 735 Mt CO₂-eq (1.9%), and almost all of that cut happens in China's
   production. The greenhouse-gas footprint of every one of the 49 countries and
   regions shrinks. The [reading guide](docs/page.md#compare-a-scenario) gives
   the figures for each featured scenario.
3. Try the others, or build your own in **Custom scenario** below the list (up
   to ten changes).

## What the results are

The explorer uses a demand-pull input–output model of the 2011 economy, built
from monetary [EXIOBASE v3.3.sm](https://doi.org/10.5281/zenodo.3533196) data
for 49 countries and regions. It follows final demand (what households,
governments and investors buy) back through every supply chain to the industries
that supply those goods and services.

The scenarios change the 2011 economy and recalculate every supply chain. They
are not forecasts. A scenario scales an industry's monetary input per euro of
output, or final spending on a product. Prices and all other input requirements
stay fixed, and nothing replaces what a scenario cuts. "Jobs" counts the people
employed to meet the demand, not full-time equivalents or new jobs.
The [reading guide](docs/page.md) explains the map and
[defines the three indicators](docs/page.md#units-and-calculation-checks).
[What each scenario changes](docs/scenarios.md) gives the exact scenario
definitions.

## Ask, agents and Python

With `?ask=` and a model server you run, an Ask panel turns a plain question into a view or a
scenario; in a browser with WebMCP, an agent can do the same through three tools. The model only
picks names from the catalogue, and the page's engine computes every number
([Ask](docs/interface.md#ask), [WebMCP](docs/interface.md#webmcp)). The same scenarios run from
Python with NumPy ([browser-engine.md](docs/browser-engine.md#use-the-engine-from-python)).
Run `just reproduce coal-power-china` to recompute the 735 Mt cut above from the published data
(an 803 MB download the first time).

## Documentation

The [documentation index](docs/README.md) lists every document by reader: people
reading the results, researchers checking the method, and contributors.

## Cite

Cite the explorer by its Zenodo concept DOI,
[doi:10.5281/zenodo.23461260](https://doi.org/10.5281/zenodo.23461260), which always
resolves to the latest release. To cite the exact version you used, take the version DOI
from that release's Zenodo page. GitHub's "Cite this repository" button
reads [CITATION.cff](CITATION.cff). Cite EXIOBASE and the RaMa-Scene engine
separately (see below and [docs/precompute.md](docs/precompute.md)).

## Licence

The code is under the MIT licence (`LICENSE`), © 2026 Simon van Lierde.

The result files in `data/` are computed from **EXIOBASE v3.3.sm** by Franco
Donati and Arjan de Koning (Zenodo, version V1, 2019-11-08,
[doi:10.5281/zenodo.3533196](https://doi.org/10.5281/zenodo.3533196)).
The Zenodo record publishes it under
[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
The result files hold scenario totals and flows. The optional
[browser export](docs/browser-engine.md) also includes matrices and derived
flow totals. All these data files are shared under CC BY 4.0. Reuse them with
credit to EXIOBASE v3.3.sm and its authors, as above, and say what was changed.

The fonts are Public Sans and Spectral, under the SIL Open Font License 1.1,
bundled from the `@fontsource` packages. The map geometry is Natural Earth,
public domain; its source is in [docs/page.md](docs/page.md#map-geometry).
