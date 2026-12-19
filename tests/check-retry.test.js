import assert from "node:assert/strict";
import { test } from "node:test";
import { retryHostError } from "../hosting/retry.js";

const hostError = new Error("the data host failed: try again (/browser-engine/store-1/L/c/27/0 bytes 0-9, status 503)");

// Each call takes the next outcome: an Error is thrown, anything else returned.
function scenario(...outcomes) {
	const fn = async () => {
		fn.calls++;
		const next = outcomes.shift();
		if (next instanceof Error) throw next;
		return next;
	};
	fn.calls = 0;
	return fn;
}

test("a scenario that passes runs once and logs nothing", async () => {
	const run = scenario("ok");
	const logs = [];
	assert.equal(await retryHostError("s1", run, (m) => logs.push(m)), "ok");
	assert.equal(run.calls, 1);
	assert.deepEqual(logs, []);
});

test("a data host 503 runs the scenario again and logs the first error", async () => {
	const run = scenario(hostError, "ok");
	const logs = [];
	assert.equal(await retryHostError("s1", run, (m) => logs.push(m)), "ok");
	assert.equal(run.calls, 2);
	assert.equal(logs.length, 1);
	assert.match(logs[0], /^s1: the data host failed: .*status 503\); running it again$/);
});

test("a second data host failure fails the check", async () => {
	const run = scenario(hostError, hostError);
	await assert.rejects(
		retryHostError("s1", run, () => {}),
		/the data host failed/,
	);
	assert.equal(run.calls, 2);
});

test("any other failure fails at once", async () => {
	const run = scenario(new Error("threaded parity: 0.1"), "ok");
	await assert.rejects(
		retryHostError("s1", run, () => {}),
		/threaded parity/,
	);
	assert.equal(run.calls, 1);
});
