import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVER_FIELDS, MAX_LEVERS } from "../src/lib/ask.js";
import { CHANGE_RANGE } from "../src/lib/live.js";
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
