import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const dirs = [];
after(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// A scratch dir with the given stubs on PATH. Each stub appends its arguments to calls.log.
function sandbox(stubs) {
	const dir = mkdtempSync(join(tmpdir(), "ci-scripts-"));
	dirs.push(dir);
	mkdirSync(join(dir, "bin"));
	for (const [name, body] of Object.entries(stubs)) {
		writeFileSync(join(dir, "bin", name), `#!/bin/sh\necho "${name} $*" >> "${join(dir, "calls.log")}"\n${body}\n`);
		chmodSync(join(dir, "bin", name), 0o755);
	}
	const run = (script, args, env) =>
		spawnSync("bash", [new URL(`../.github/scripts/${script}`, import.meta.url).pathname, ...args], {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, ...env, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
		});
	const calls = () => (existsSync(join(dir, "calls.log")) ? readFileSync(join(dir, "calls.log"), "utf8") : "");
	return { dir, run, calls };
}

// r2-put-once.sh: aws answers put-object as `put` says, and head-object with `head`.
const BODY = "shard bytes";
const md5 = createHash("md5").update(BODY).digest("hex");
function putOnce({ put, head = {} }) {
	const answers = {
		ok: "exit 0",
		exists: 'echo "An error occurred (PreconditionFailed) when calling the PutObject operation" >&2; exit 254',
		denied: 'echo "An error occurred (AccessDenied) when calling the PutObject operation" >&2; exit 254',
	};
	const s = sandbox({
		aws: `case "$2" in put-object) ${answers[put]} ;; head-object) echo '${JSON.stringify(head)}' ;; esac`,
	});
	writeFileSync(join(s.dir, "file"), BODY);
	const r = s.run("r2-put-once.sh", ["store-1/A/c/0/0", "file", "application/octet-stream"], {
		BUCKET: "bucket",
		AWS_ENDPOINT_URL: "https://r2.example.org",
	});
	return { ...r, calls: s.calls() };
}

test("r2-put-once: a new key is written", () => {
	const r = putOnce({ put: "ok" });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.match(r.stdout, /^put store-1\/A\/c\/0\/0$/m);
	assert.match(r.calls, /--if-none-match \*/);
	assert.doesNotMatch(r.calls, /head-object/);
});

test("r2-put-once: a key that holds the same size and MD5 is kept", () => {
	const r = putOnce({ put: "exists", head: { ContentLength: BODY.length, ETag: `"${md5}"` } });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.match(r.stdout, /kept store-1\/A\/c\/0\/0: already there/);
});

for (const [what, head] of [
	["size", { ContentLength: BODY.length + 1, ETag: `"${md5}"` }],
	["MD5", { ContentLength: BODY.length, ETag: `"${"0".repeat(32)}"` }],
]) {
	test(`r2-put-once: a key that holds another ${what} fails`, () => {
		const r = putOnce({ put: "exists", head });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /::error::store-1\/A\/c\/0\/0 already holds another object/);
	});
}

test("r2-put-once: any other write error fails without a lookup", () => {
	const r = putOnce({ put: "denied" });
	assert.equal(r.status, 1);
	assert.match(r.stdout, /::error::Could not write store-1\/A\/c\/0\/0: .*AccessDenied/);
	assert.doesNotMatch(r.calls, /head-object/);
});

// preview-retire.sh's sweep: curl stands in for the Cloudflare API and each address, gh for
// the pull request reads.
test("preview-retire: the sweep deletes only closed pull requests' previews, never production", () => {
	const workers = ["ramascene-explorer", "ramascene-explorer-pr-12", "ramascene-explorer-pr-13x"];
	const s = sandbox({
		curl: `case "$*" in
  *"-X DELETE"*) echo 200 ;;
  */scripts) echo '${JSON.stringify({ result: workers.map((id) => ({ id })) })}' ;;
  */subdomain) echo '{"result":{"subdomain":"acme"}}' ;;
  *) echo 404 ;;
esac`,
		gh: 'echo "closed false"',
	});
	const r = s.run("preview-retire.sh", [], {
		CLOUDFLARE_API_TOKEN: "token",
		CLOUDFLARE_ACCOUNT_ID: "account",
		GH_TOKEN: "gh-token",
		REPO: "owner/ramascene-explorer",
		SLUG: "ramascene-explorer",
		PRS: "",
		PROBE_WAITS: "",
		GITHUB_STEP_SUMMARY: "",
	});
	assert.equal(r.status, 0, r.stdout + r.stderr);
	const deletes = s
		.calls()
		.split("\n")
		.filter((l) => l.includes("-X DELETE"))
		.map((l) => l.match(/\/scripts\/([^?]+)\?/)[1]);
	assert.deepEqual(deletes, ["ramascene-explorer-pr-12"]);
	assert.match(s.calls(), /^gh api repos\/owner\/ramascene-explorer\/pulls\/12 /m);
	assert.doesNotMatch(s.calls(), /pulls\/13x/);
	assert.match(r.stdout, /Retired ramascene-explorer-pr-12: https:\/\/ramascene-explorer-pr-12\.acme\.workers\.dev/);
});
