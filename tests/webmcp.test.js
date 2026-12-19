import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LEVER_FIELDS } from "../src/lib/ask.js";
import { CHANGE_RANGE, MAX_LEVERS } from "../src/lib/live.js";
import { registerTools } from "../src/lib/webmcp.js";

// the tools as an agent's browser receives them; one refusal thrown synchronously, as an older
// trial build may, must not stop the others
function registered() {
	const tools = [];
	globalThis.document = {
		modelContext: {
			registerTool(tool) {
				if (tool.name === "find_names") throw new TypeError("refused");
				tools.push(tool);
			},
		},
	};
	try {
		registerTools({ panel: {}, meta: {}, ui: {}, setMode() {}, drawn() {}, signal: undefined });
	} finally {
		delete globalThis.document;
	}
	return Object.fromEntries(tools.map((t) => [t.name, t]));
}

test("run_whatif's lever schema has the Ask panel's fields and the engine's limits", () => {
	const { run_whatif, show_view } = registered();
	assert.ok(show_view);
	const levers = run_whatif.inputSchema.properties.levers;
	assert.equal(levers.maxItems, MAX_LEVERS);
	assert.deepEqual(Object.keys(levers.items.properties), LEVER_FIELDS);
	assert.deepEqual(levers.items.required, LEVER_FIELDS);
	const change = levers.items.properties.change_percent;
	assert.deepEqual([change.minimum, change.maximum], [CHANGE_RANGE.min, CHANGE_RANGE.max]);
});

const { catalog, lever } = JSON.parse(readFileSync(new URL("./ask-cases.json", import.meta.url), "utf8"));
// find_names is the one the stand-in refuses, so its execute is read from the registered list here
function tool(name, opts) {
	const tools = [];
	globalThis.document = { modelContext: { registerTool: (t) => tools.push(t) } };
	try {
		registerTools({ panel: {}, meta: {}, ui: {}, setMode() {}, drawn() {}, signal: undefined, ...opts });
	} finally {
		delete globalThis.document;
	}
	return tools.find((t) => t.name === name).execute;
}

test("the tools turn a bad call, a missing catalogue, a stop and a failed run into errors", async () => {
	const panel = { catalogue: async () => catalog, cancelRun() {} };
	await assert.rejects(
		tool("find_names", { panel })({ kind: "towns", query: "x" }),
		/kind must be one of products, regions, industries/,
	);
	await assert.rejects(
		tool("find_names", { panel: { catalogue: async () => null } })({ kind: "products", query: "x" }),
		/did not load/,
	);
	await assert.rejects(tool("show_view", { ui: { indicator: 5, who: 0 } })({}), /changes nothing/);
	const run = (result) => tool("run_whatif", { panel: { ...panel, runScenario: async () => result } });
	const stopped = AbortSignal.abort();
	await assert.rejects(run({ ok: true })({ levers: [lever] }, { signal: stopped }), /cancelled/);
	await assert.rejects(run({ cancelled: true })({ levers: [lever] }), /cancelled/);
	await assert.rejects(run({ ok: false, text: "the run failed: out of memory" })({ levers: [lever] }), /out of memory/);
	await assert.rejects(run({ ok: true })({ levers: [{ ...lever, product: "Unobtainium" }] }), /not in the catalogue/);
});

test("stopping run_whatif mid-run cancels the panel's run", async () => {
	const stop = new AbortController();
	let cancelled = 0;
	const panel = {
		catalogue: async () => catalog,
		cancelRun: () => cancelled++,
		runScenario: async () => {
			stop.abort();
			return { cancelled: true };
		},
	};
	await assert.rejects(tool("run_whatif", { panel })({ levers: [lever] }, { signal: stop.signal }), /cancelled/);
	assert.equal(cancelled, 1);
});
