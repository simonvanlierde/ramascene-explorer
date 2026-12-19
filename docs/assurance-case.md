# Assurance case

This page describes controls against misleading links, changed data files and compromised builds.
It also records what those controls cannot establish.
See [security.md](security.md) for URL validation and [publishing.md](publishing.md) for release verification.

## Threat model

The page is static: files served as a Cloudflare Worker's static assets, with no Worker
code, and the published data from a public R2 hostname by hash, with no login.
It sets no cookies; the only thing it stores is the reader's theme choice, in their browser.
It has four threats:

1. **A crafted link** whose `?api=`, `?ask=` or `?data=` makes the page load data from
   somewhere else, send the reader's questions there, or show it as a real result.
2. **A swapped data file.** `embodied.parquet` lives on the `data-2011-r2`
   release, outside git, and the browser matrix archive on `data-2011`.
3. **A hijacked dependency or action** that runs in CI or ends up in the
   bundle.
4. **A file passed off as ours:** a tarball or Parquet file someone says came
   from this repository.

Out of scope: a job API the user picks with `?api=`. The page cannot tell a
good one from a bad one, so it labels a live result with its origin.

## Trust boundaries

| Boundary | What crosses it | Who controls the far side |
| --- | --- | --- |
| The URL | `?api=`, `?ask=`, `?data=` | whoever wrote the link |
| A job API | catalog, job results | whoever runs that origin |
| Release assets | `embodied.parquet`, the browser matrix archive, the `dist` tarball | anyone with write access to releases |
| Build and CI | npm and PyPI packages, actions | their publishers |

## Secure design

- **Least privilege.** Workflows default to `contents: read`, and a job gets
  a write permission only where it needs one, with the reason in a comment.
  In `release.yml` the job that runs `pnpm install` cannot sign or upload, and
  the job that signs runs no repository code.
  In `cloudflare.yml` the job that installs and builds holds no secrets, and the
  jobs with the deploy token install without scripts and deploy the built artifact.
- **Fail-safe defaults.** `?api=`, `?ask=` and `?data=` pass an allow-list or are
  ignored; for `?api=` and `?data=` the status line says so. `cloudflare.yml` refuses data not marked
  `exiobase-v3`, and every download of `embodied.parquet` must match the hash
  in `data/embodied.sha256`.
  The browser archive must match `data/browser-engine-zarr.sha256`. Its store
  path includes a hash of every file, so deployment cannot silently mix exports.
- **Small attack surface.** No server, cookies or login. The
  Content-Security-Policy header (`public/_headers`) allows scripts and fonts from the
  page's own origin only.
- **Reviewed changes.** `main` takes changes only through pull requests with
  the required checks, and refuses force-pushes and deletion.

## Common weaknesses

- **Cross-site scripting (CWE-79).** The page renders data as text, never
  through `innerHTML` or `{@html}`, so a job API's text cannot add markup.
- **Improper input validation (CWE-20).** `apiUrl`, `dataUrl` and
  `scenarioBody` check every value from the URL and the form;
  `tests/live.test.js` and `tests/explorer.test.js` cover them.
- **Untrusted components (CWE-1357).** Actions are pinned to commit SHAs. No
  release younger than 7 days is installed, CI installs from the lockfiles
  only, zizmor and actionlint check the workflows, and a pull request that
  adds a dependency with a known advisory fails. CONTRIBUTING's Dependencies
  section names the files.
- **Downloads without an integrity check (CWE-494).** Release files carry a
  build provenance attestation;
  [publishing.md](publishing.md#check-a-release-file) shows how to verify one.

## Limits

- Releases v0.1.0 to v0.3.1 have no attestation.
- The browser matrix archive is pinned by SHA-256; it has no separate attestation.
  A software release's attested `dist` tarball includes those matrices.
- The `embodied.parquet` attestation says this workflow vouched for a file
  with that hash, not that it ran `pipeline/precompute.py`: the file is built locally.
- The deployed site is not checked against the release tarball, since
  `cloudflare.yml` deploys every push to `main`, which may be later than the tag. `release.yml` makes the
  release only for a `v*` tag on `main` that matches `package.json`, and only the maintainer can push one.
