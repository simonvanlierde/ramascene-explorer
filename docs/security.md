# Security of the page

This page covers the technical surface. To report a vulnerability, follow
[.github/SECURITY.md](../.github/SECURITY.md).

## A static site

The published page is static files, served as a Cloudflare Worker's static assets with
no Worker code ([publishing.md](publishing.md#cloudflare)). There is no database, login or
cookie. The one thing the page stores is the light or dark theme you pick, in this
browser's `localStorage` (`src/view.svelte.js`). Without `?api=` or `?ask=` it fetches only
its own files and the published data from the [data host](publishing.md#data-host) by hash
([page.md](page.md#live-scenarios-optional)). How those files are built and
checked is in [publishing.md](publishing.md).

The Content-Security-Policy is a header, set in `public/_headers`, so it also governs the
dedicated workers (a `<meta>` policy does not). It allows scripts, workers, styles and fonts from the
page's own origin only (plus inline styles), and `'wasm-unsafe-eval'` for scripts: the workers compile
the WebAssembly kernel. `connect-src` allows any `https:` origin, the data host among them,
because `?api=` can name any https job API and `?ask=` any https model server, and loopback over
http. The page renders data as text, never through `innerHTML` or Svelte's `{@html}`, so a job API's
text cannot add markup. `vite preview` sends the same header, so the browser tests run under it;
`vite dev` sends none. `Referrer-Policy: no-referrer` keeps the page's address out of requests to
those servers and the data host.

`public/_headers` also sets `frame-ancestors 'none'`, `object-src 'none'` and `base-uri 'none'`,
`X-Frame-Options: DENY`, and `Strict-Transport-Security` for one year, so no other site can frame the page.

The custom-scenario worker reads only the page's own browser dataset.
It sends no scenario to an external service. Matrix dimensions, finite values,
ids and percentage bounds are checked. Every matrix read is a single byte range
inside a shard whose size the manifest records, and a server that ignores Range
is refused, for the matrices and the embodied-flows Parquet file alike. Shard indexes must point inside their shard. The WebAssembly
kernel decodes each chunk and stops one byte past the row's size, and the
chunk's gzip size field and CRC-32 must match, so a crafted chunk cannot grow
past one row. The page and the custom-scenario worker each keep one activity clock for all their range
reads. Each aborts a read once none of its reads has received data for 60 s.
It then tries the read once more on a fresh request, and the read fails if that try stalls too. The first load
fails after two minutes, and a threaded calculation call that runs over two minutes
is retried once on one thread. The data archive is pinned by `data/browser-engine-zarr.sha256` in CI
and publishing.

## What `?api=` accepts

`apiUrl` in `src/lib/live.js` turns the value into an origin, or ignores it. It accepts
a value only if:

- it parses as a URL;
- the scheme is `https`, or `http` with the host `127.0.0.1` or `localhost`
  (`[::1]` is refused);
- it has no user name or password, query, fragment, or path beyond `/`.

A refused value shows in the status line and the page stays static.
`tests/live.test.js` covers these cases.

The page then talks only to that origin, without cookies
([interface.md](interface.md#job-api) lists the calls). `scenarioBody` builds
the request from the form and throws on anything but integer ids and a finite
number from −100 to +1000. `liveFlows` refuses a job whose flows do not fit
the page's layout or hold a value that is not a number.

## Trusting a live result

A link with `?api=https://other.example` names that origin on the custom
scenario card. The page contacts it only when someone opens the form with Set up
(for its catalog) and clicks Run (to send the job), so opening a link sends the
visitor's address nowhere else. The page cannot
tell a good job API from a bad one, and a bad one can return wrong numbers.
So a live result is labelled "computed by the job API",
with the API's origin and provenance: check that origin before you trust it.
A live run never enters the shared link.

## What `?ask=` sends

`askUrl` in `src/lib/live.js` checks the value like `?api=` (scheme, host, no user name,
password, query or fragment), but keeps the path, since model servers serve at `/v1`. The
Ask panel then sends the reader's question, a fixed prompt and the catalogue's names to
`POST {base}/chat/completions`, and asks `GET {base}/models` when `?askmodel=` is absent
([interface.md](interface.md#ask)). Nothing else goes there: no scenario, cookies or
results. It sends nothing until someone asks a question.

A crafted link can point the questions at any https server, which then reads what the
reader types. The panel shows the base URL above the question field: check it before you
ask. A redirect is refused, so the questions cannot move on to another host. The answer
goes through the same checks as a typed scenario: it must be a JSON object with a known
action, whose names are in the catalogue and whose changes are within −100 to +1000 percent, and its text is
shown as text, after "The model says:", so it cannot pass for the page's own words. The run is computed by the page's own engine and stays out of the link.

## WebMCP tools

The tools in `src/lib/webmcp.js` ([interface.md](interface.md#webmcp)) are open to any agent the
reader runs in their browser, on this page's origin only: the page sends `frame-ancestors 'none'`,
and WebMCP's `tools` feature defaults to the page's own origin. They can change the view and run a
custom scenario in the reader's own tab, through the same checks as the form, and do nothing the
reader could not do by hand. A call loads the scenario data the custom form loads, from the same
data host. The page itself sends nothing else; each result goes to the agent that called the tool.
Every string in a result comes from the page's own data, or from the agent's input once its names
have been checked against the catalogue.

## What `?data=` accepts

`dataUrl` in `src/lib/explorer.js` accepts only a relative path ending in `.json`: the
first segment holds word characters and dashes, later segments may also hold
dots, and no segment is `..`. So `?data=` cannot point at another origin. Any
other value shows in the status line and the page reads `data/results.json`. A
file whose `data_kind` is not `exiobase-v3` gets the red synthetic-data banner.

## Cloudflare

The [Cloudflare deployment](publishing.md#cloudflare) and its pull-request previews send
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. The browser can then use shared memory;
the [threaded kernel](browser-engine.md#browser-threads) uses it for broad dense calculations.

The hosting Worker runs no code and has no bindings: it serves the built files only. The
bucket is public, read-only, on its own hostname, with CORS for any origin: keep only
public data, keyed by hash, in it. The Worker also sends `Access-Control-Allow-Origin: *` on
`/ramascene-explorer/data/*`, so only public data belongs in the build's `data/` folder.
R2 credentials stay on Cloudflare or in the deployment environment, never in the browser.
The deploy token is a secret on the `cloudflare` GitHub environment and can change Workers
only. The environment allows every branch, because pull requests deploy previews, so any
workflow on a branch of this repository could name it and read the token. That includes the
retire run when a pull request turns draft, which runs the branch's own `preview-retire.yml`.
The workflows skip forks, drafts and bot pull requests, but a branch can change its own copy
of them, so the real limit is write access to the repository. Neither `wrangler.jsonc` nor
`wrangler.preview.jsonc` binds the R2 bucket, but the token can still deploy a Worker with
code and a binding to it, and a binding can always write, so a workflow holding the token
could write to the bucket; the bucket lock below is what protects the published data. The
deploy job builds without the Cargo cache, so a poisoned cache cannot reach the token.
`data.yml` is the only workflow meant to write to R2, with a token scoped to the one bucket,
on the `data` environment, which takes `data-*` tags only. It writes each object once and
never deletes. `cloudflare.yml` promotes a version to production only from `main`. Bucket lock rules on `embodied/` and `browser-engine/` refuse any
overwrite or delete there for 365 days after an upload, whoever writes. `data.yml` compares each existing object's ETag, which R2
computes from the bytes, so it notices a replaced object.

## Secrets

The workflows hold three Cloudflare credentials, each as a secret on one GitHub environment:

| Secret | Environment | Can change |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | `cloudflare` | Workers only |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | `data` | the one R2 bucket |

Everything else uses GitHub's own short-lived token or, for attestations, the run's OIDC
identity, so there is nothing else to rotate.

- Each token gets an expiry date at Cloudflare of at most one year.
- Replace a token before it expires, at once if it may have leaked, and when anyone who could
  read it loses access. Make the new token with the same scope, update the environment secret,
  run the workflow that uses it, then delete the old token at Cloudflare.
- Only the maintainer can read or change the secrets.
