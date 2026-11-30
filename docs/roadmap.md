# Roadmap

What is planned for the next year (to late 2027), in rough order. None of it has a date.

## Planned

- **A newer EXIOBASE vintage.** [v3.8.2](https://doi.org/10.5281/zenodo.3583070)
  has the same 200 products and 49 regions as the v3.3.sm data used now, so the engine reads it once the arrays are converted. It is
  licensed CC BY-SA 4.0, so the derived data would be share-alike; later vintages need the
  publisher's permission to publish multipliers. The move waits on that licence question.
- **A second database.** [Licences and data terms](databases.md) of BONSAI, GLORIA, FIGARO and physical tables.
  Their regions differ from the fixed 49, so none can use the map yet.
- **Final demand by category.** Show how households, government, investment and other
  final demand contribute to the consumption footprint for a selected country or World.
  Start with the Sankey and its table for published runs.

  The current input has one final-demand column per consuming country. First recover the
  source columns for the release's dataset. Document how every source column maps to a
  category and check that the columns reproduce the all-demand input.

  Recompute the baseline and published scenarios for the next data release. Use a
  versioned Parquet layout that still loads one run at a time. For each indicator and
  selection, check that the signed category values sum to the all-demand footprint and
  that the category changes sum to the total scenario change. The table shows signed
  values. Older data files, custom scenarios and job API runs continue to show aggregate
  final demand.

## Available

- [Browser scenarios](browser-engine.md) use float64 Woodbury updates on a float32 Zarr store
  and read only the rows a scenario needs. CI checks every published scenario against
  RaMa-Scene at relative 1e-6.
- The browser reader joins the [agreement table](../brightway-check/README.md).
- **World** in the country list: the map, strip and Sankey show the world total and its split
  over the five regions (`?region=world`).
- Up to 10 changes in one custom scenario, in the browser and on the job API.
- **One message catalog.** The page's text is in `src/lib/messages.js`, and every number is
  formatted for its one `LOCALE`, so a translation is mostly a second object there. The Ask
  panel's wording (`src/lib/ask.js`) and the data-reload error stay outside it. Translations
  are not planned, but contributed ones are welcome.

## Not planned

- A server for the published page. It stays static; custom scenarios against the job API
  stay opt-in behind `?api=` ([interface.md](interface.md)).
- Forecasts. Every scenario changes final demand or technical coefficients in the 2011
  economy; there is no projection step.
