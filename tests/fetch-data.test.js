import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const dirs = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// A copy of the script in a scratch checkout, with a curl on PATH that records that it ran and,
// given a body, writes it to its --output file as a download would. It finds the file by the long
// flag, so the script must keep passing --output rather than -o.
function checkout({ pinned, named = pinned, body, existing }) {
	const dir = mkdtempSync(join(tmpdir(), "fetch-data-"));
	dirs.push(dir);
	mkdirSync(join(dir, "scripts"));
	mkdirSync(join(dir, "data"));
	mkdirSync(join(dir, "bin"));
	copyFileSync(new URL("../scripts/fetch-data.sh", import.meta.url), join(dir, "scripts/fetch-data.sh"));
	writeFileSync(join(dir, "data/embodied.sha256"), `${pinned}  data/embodied.parquet\n`);
	writeFileSync(join(dir, "data/results.json"), JSON.stringify({ provenance: { embodied: { sha256: named } } }));
	if (existing !== undefined) writeFileSync(join(dir, "data/embodied.parquet"), existing);
	const download =
		body === undefined ? "exit 7" : `while [ "$1" != --output ]; do shift; done\nprintf %s '${body}' > "$2"`;
	writeFileSync(join(dir, "bin/curl"), `#!/bin/sh\ntouch "${join(dir, "curl-ran")}"\n${download}\n`);
	chmodSync(join(dir, "bin/curl"), 0o755);
	const run = (...args) =>
		spawnSync("bash", [join(dir, "scripts/fetch-data.sh"), ...args], {
			encoding: "utf8",
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
		});
	const file = (name) => (existsSync(join(dir, "data", name)) ? readFileSync(join(dir, "data", name), "utf8") : null);
	return { run, file, curlRan: () => existsSync(join(dir, "curl-ran")) };
}

test("an unknown argument prints the usage and exits 2", () => {
	const c = checkout({ pinned: "a".repeat(64), named: "a".repeat(64) });
	const r = c.run("everything");
	assert.equal(r.status, 2);
	assert.match(r.stderr, /^usage: .*\[embodied\|store\|all\]/);
	assert.equal(c.curlRan(), false);
});

test("results.json naming other flows than the pinned checksum exits 1 before any download", () => {
	const c = checkout({ pinned: "a".repeat(64), named: "b".repeat(64) });
	const r = c.run("embodied");
	assert.equal(r.status, 1);
	assert.match(r.stderr, /names embodied flows b{64}, but data\/embodied\.sha256 pins a{64}/);
	assert.equal(c.curlRan(), false);
});

test("a file that already matches its checksum is kept without a download", () => {
	const c = checkout({ pinned: sha256("flows"), existing: "flows" });
	const r = c.run("embodied");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /data\/embodied\.parquet matches data\/embodied\.sha256, not downloading/);
	assert.equal(c.curlRan(), false);
});

test("a download that matches the checksum replaces the stale file", () => {
	const c = checkout({ pinned: sha256("new flows"), existing: "old flows", body: "new flows" });
	const r = c.run("embodied");
	assert.equal(r.status, 0, r.stderr);
	assert.equal(c.file("embodied.parquet"), "new flows");
	assert.equal(c.file("embodied.parquet.part"), null);
});

test("a download that does not match the checksum exits 1 and leaves the old file", () => {
	const c = checkout({ pinned: sha256("new flows"), existing: "old flows", body: "tampered flows" });
	const r = c.run("embodied");
	assert.equal(r.status, 1);
	assert.match(r.stdout + r.stderr, /embodied\.parquet\.part: FAILED/);
	assert.equal(c.file("embodied.parquet"), "old flows");
});
