<!-- v0.9.1 -->
RaMa-Scene Explorer traces the supply chains behind a country's consumption, using EXIOBASE data for 2011, and lets you change one thing in that economy to see what follows.

- **Check a headline number yourself.** `just reproduce coal-power-china` recomputes the README's −735 Mt CO₂-eq from the published data with the Python engine and prints it beside the published value. [How it works](https://github.com/simonvanlierde/ramascene-explorer/blob/main/docs/browser-engine.md#use-the-engine-from-python)
- **Know what each indicator counts.** The reading guide now says which gases and warming factors (IPCC AR4 GWP100) make up greenhouse-gas emissions, and which EXIOBASE rows make up metal ores and jobs. [Units](https://github.com/simonvanlierde/ramascene-explorer/blob/main/docs/page.md#units-and-calculation-checks)
- **Releases with their files.** The release workflow now makes the release itself, so each release carries the attested site build, its SBOM and checksums. v0.9.0 has none of these.

The [changelog](https://github.com/simonvanlierde/ramascene-explorer/blob/main/CHANGELOG.md#091---2026-12-01) lists every change.
