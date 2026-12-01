import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browserProvenance } from "../src/lib/browser-engine/browser-results.js";
import { at } from "../src/lib/embodied.js";
import { compare } from "../src/lib/explorer.js";
import {
	apiUrl,
	CHANGE_RANGE,
	catalogName,
	catalogTree,
	filterTree,
	formChange,
	ignoredApi,
	jobRun,
	LIVE_STATUS,
	liveClauses,
	liveData,
	liveFlows,
	liveProvenance,
	liveText,
	rootNamed,
	scenarioBody,
	unreachableMessage,
	waitForJob,
} from "../src/lib/live.js";

// A job as GET /jobs/{id} returns it once succeeded (numbers made up, shape real).
const job = {
	id: "abc123",
	status: "succeeded",
	scenario: {
		label: "custom scenario",
		model_details: [{ product: [180], originReg: [1], consumedBy: [198], consumedReg: [2], techChange: [-20] }],
		reference_check: false,
	},
	started_at: "2026-09-27T01:00:00+00:00",
	finished_at: "2026-09-27T01:01:00+00:00",
	duration_s: 60.04,
	peak_rss_bytes: 1.7 * 2 ** 30,
	result: {
		regions: ["Europe", "Africa"],
		indicators: [{ id: 5, name: "GHG emissions: Total", unit: "kg CO2eq" }],
		results: {
			baseline: { 5: { Europe: 100, Africa: 50 } },
			scenario: { 5: { Europe: 90, Africa: 50 } },
		},
		reference_validation: null,
		provenance: {
			engine: { branch: "feat/engine-package", commit: "7fb5f4c", dirty: false },
			dataset: { name: "EXIOBASE v3.3.sm", doi: "10.5281/zenodo.3533196", year: 2011, file_suffix: "v4" },
			python: "3.14.7",
			numpy: "2.5.3",
			django: "5.2.17",
		},
	},
};

test("no ?api=, no panel", () => {
	assert.equal(apiUrl(""), null);
	assert.equal(apiUrl("?scenario=x"), null);
	assert.equal(ignoredApi(""), null);
});

test("loopback over http and anything over https are accepted, as a bare origin", () => {
	assert.equal(apiUrl("?api=http://127.0.0.1:8020"), "http://127.0.0.1:8020");
	assert.equal(apiUrl("?api=http://localhost:8020/"), "http://localhost:8020");
	assert.equal(apiUrl("?api=https://jobs.example.org"), "https://jobs.example.org");
});

test("anything else is refused and reported", () => {
	for (const bad of [
		"http://jobs.example.org",
		"http://127.0.0.1.evil.example:8020",
		"javascript:alert(1)",
		"data:text/html,x",
		"https://user:pw@jobs.example.org",
		"https://jobs.example.org/prefix",
		"https://jobs.example.org/?x=1",
		"not a url",
		"http://[::1]:8020", // the job API's allowed hosts refuse [::1] with 400
	]) {
		const search = `?api=${encodeURIComponent(bad)}`;
		assert.equal(apiUrl(search), null, bad);
		assert.equal(ignoredApi(search), bad);
	}
});

test("form values become the explorer's model_details format", () => {
	const body = scenarioBody([
		{ product: "180", originReg: "1", consumedBy: "198", consumedReg: "2", techChange: "-20" },
	]);
	assert.deepEqual(body, { label: "custom scenario", model_details: job.scenario.model_details });
});

test("each lever becomes its own model_details entry, and one bad lever stops the run", () => {
	const form = { product: "180", originReg: "1", consumedBy: "198", consumedReg: "2" };
	const body = scenarioBody([
		{ ...form, techChange: "-20" },
		{ ...form, product: "181", consumedBy: "276", techChange: "5" },
	]);
	assert.deepEqual(
		body.model_details.map((s) => [s.product, s.consumedBy, s.techChange]),
		[
			[[180], [198], [-20]],
			[[181], [276], [5]],
		],
	);
	assert.throws(
		() =>
			scenarioBody([
				{ ...form, techChange: "-20" },
				{ ...form, techChange: "" },
			]),
		/finite/,
	);
	assert.throws(
		() =>
			scenarioBody([
				{ ...form, techChange: "-20" },
				{ ...form, techChange: "2000" },
			]),
		/between/,
	);
	assert.throws(() => scenarioBody([]), /at least one/);
	// the message names the form's 1-based change
	assert.throws(
		() =>
			scenarioBody([
				{ ...form, techChange: "-20" },
				{ ...form, techChange: "2000" },
			]),
		/^Error: change 2: the change must be between/,
	);
	assert.throws(() => scenarioBody([{ ...form, product: "x", techChange: "1" }]), /^Error: change 1: not an id: x/);
});

test("the job API's 0-based model_details.N reads as the form's change N + 1", () => {
	assert.equal(
		formChange("model_details.3.techChange.0: Input should be >= -100"),
		"change 4.techChange.0: Input should be >= -100",
	);
	assert.equal(formChange("model_details[0].product: Field required"), "change 1.product: Field required");
});

test("liveText joins one clause per lever with and, and counts past two", () => {
	const catalog = {
		products: [{ id: 180, name: "Motor vehicles" }],
		regions: [
			{ id: 1, name: "Europe" },
			{ id: 2, name: "Africa" },
		],
		consumers: [
			{ id: 198, name: "Manufacture of motor vehicles" },
			{ id: 276, name: "Y: Final Consumption", final: true },
		],
	};
	const [first] = job.scenario.model_details;
	const two = { scenario: { model_details: [first, { ...first, consumedBy: [276], techChange: [5] }] } };
	assert.equal(
		liveText(two, catalog),
		"Manufacture of motor vehicles in Africa required 20% less motor vehicles from Europe per unit of output and final demand in Africa for motor vehicles from Europe rose by 5%",
	);
	const ten = { scenario: { model_details: Array.from({ length: 10 }, () => first) } };
	assert.equal(liveText(ten, catalog), "10 changes were made together");
	assert.equal(liveClauses(ten, catalog).length, 10);
	assert.ok(liveText(ten, catalog).length < 40);
	// a lever with several consumers names each; sections 1 to 15 read as all industries
	const both = { scenario: { model_details: [{ ...first, consumedBy: [198, 276] }] } };
	assert.match(liveText(both, catalog), /^Manufacture of motor vehicles and Final demand in Africa required/);
	const all = { scenario: { model_details: [{ ...first, consumedBy: Array.from({ length: 15 }, (_, i) => i + 1) }] } };
	assert.match(liveText(all, catalog), /^All industries in Africa required 20% less/);
	// the Ask panel sends them in the order the model named them
	const shuffled = {
		scenario: { model_details: [{ ...first, consumedBy: [2, 1, ...Array.from({ length: 13 }, (_, i) => i + 3)] }] },
	};
	assert.match(liveText(shuffled, catalog), /^All industries in Africa required 20% less/);
});

test("a change that is not a finite number never leaves the page", () => {
	const form = { product: "180", originReg: "1", consumedBy: "198", consumedReg: "2" };
	for (const techChange of ["", "abc", "Infinity", "NaN", "1e400"]) {
		assert.throws(() => scenarioBody([{ ...form, techChange }]), /finite/, techChange);
	}
	assert.throws(() => scenarioBody([{ ...form, product: "1.5", techChange: "0" }]), /not an id/);
});

test("a change outside the job API's range never leaves the page", () => {
	const form = { product: "180", originReg: "1", consumedBy: "198", consumedReg: "2" };
	// the job API's own range (GET /catalog tech_change_percent) is the default
	assert.deepEqual(CHANGE_RANGE, { min: -100, max: 1000 });
	for (const techChange of ["-100.1", "-500", "1000.5"])
		assert.throws(() => scenarioBody([{ ...form, techChange }]), /between −100 and 1000/, techChange);
	for (const techChange of ["-100", "0", "1000"]) assert.doesNotThrow(() => scenarioBody([{ ...form, techChange }]));
	// a catalog that advertises a narrower range wins
	assert.throws(() => scenarioBody([{ ...form, techChange: "60" }], { min: -50, max: 50 }), /between −50 and 50/);
});

test("a live result is compared with its own job's baseline", () => {
	const data = liveData(job);
	assert.equal(data.status, LIVE_STATUS);
	const rows = compare(data, { scenario: "live", indicator: "5" });
	assert.deepEqual(
		rows.map((r) => [r.region, r.baseline, r.scenario, r.delta, r.percent]),
		[
			["Europe", 100, 90, -10, -10],
			["Africa", 50, 50, 0, 0],
		],
	);
});

test("the provenance says live, not precomputed, and carries the job's measurements", () => {
	const rows = Object.fromEntries(liveProvenance(job, "http://127.0.0.1:8020"));
	assert.equal(rows.Status, "computed by the job API");
	assert.match(rows["Job API"], /127\.0\.0\.1:8020 · job abc123/);
	assert.match(rows.Engine, /feat\/engine-package · 7fb5f4c/);
	assert.match(rows.Computed, /60\.0 s/);
	assert.match(rows.Runtime, /peak RSS 1\.70 GiB/);
	assert.match(rows["Reference check"], /not requested/);
});

test("polling stops at a final status", async () => {
	const seen = [];
	const statuses = ["queued", "running", "succeeded"];
	const fetchJson = async () => ({ id: "j", status: statuses.shift() });
	const final = await waitForJob(fetchJson, "u", { interval: 1, onUpdate: (j) => seen.push(j.status) });
	assert.equal(final.status, "succeeded");
	assert.deepEqual(seen, ["queued", "running", "succeeded"]);
});

test("polling outlasts a failed poll but not three in a row", async () => {
	const answers = [
		new TypeError("Failed to fetch"),
		{ id: "j", status: "running" },
		new Error("502: Bad Gateway"),
		{ id: "j", status: "succeeded" },
	];
	const flaky = async () => {
		const a = answers.shift();
		if (a instanceof Error) throw a;
		return a;
	};
	assert.equal((await waitForJob(flaky, "u", { interval: 1 })).status, "succeeded");
	let calls = 0;
	const down = async () => {
		calls++;
		throw new TypeError("Failed to fetch");
	};
	await assert.rejects(waitForJob(down, "u", { interval: 1 }), /Failed to fetch/);
	assert.equal(calls, 3);
});

test("polling stops at once when its signal aborts", async () => {
	const controller = new AbortController();
	let calls = 0;
	const stopped = async () => {
		calls++;
		controller.abort();
		throw new DOMException("The operation was aborted.", "AbortError");
	};
	await assert.rejects(waitForJob(stopped, "u", { interval: 1, signal: controller.signal }), { name: "AbortError" });
	assert.equal(calls, 1);
});

test("an abort during the wait between polls stops polling at once", async () => {
	const controller = new AbortController();
	const running = async () => {
		setTimeout(() => controller.abort(), 5);
		return { id: "j", status: "running" };
	};
	const started = Date.now();
	await assert.rejects(waitForJob(running, "u", { interval: 60_000, signal: controller.signal }), {
		name: "AbortError",
	});
	assert.ok(Date.now() - started < 1000);
});

test("each wait between polls removes its abort listener when the timer ends it", async () => {
	let listeners = 0;
	const signal = {
		aborted: false,
		throwIfAborted() {},
		addEventListener: () => listeners++,
		removeEventListener: () => listeners--,
	};
	let polls = 0;
	const job = async () => ({ id: "j", status: ++polls < 4 ? "running" : "succeeded" });
	await waitForJob(job, "u", { interval: 1, signal });
	assert.equal(listeners, 0);
});

test("the custom panel's code loads on demand, and only it contacts the job API", () => {
	const app = readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
	assert.match(app, /\{#await import\("\.\/LivePanel\.svelte"\)/);
	assert.doesNotMatch(app, /import LivePanel|id="live"/);
	// The panel component is the only place that fetches from the API.
	assert.doesNotMatch(readFileSync(new URL("../src/lib/live.js", import.meta.url), "utf8"), /fetch\(/);
});

test("unreachableMessage: a network failure reads as offline, an HTTP error keeps its detail", () => {
	const offline = unreachableMessage("http://127.0.0.1:8020", new TypeError("Failed to fetch"));
	assert.match(offline, /^Could not reach the job API at http:\/\/127\.0\.0\.1:8020/);
	assert.match(offline, /Precomputed scenarios still work/);
	assert.doesNotMatch(offline, /Failed to fetch/);
	const http = unreachableMessage("http://127.0.0.1:8020", new Error("503: Service Unavailable"));
	assert.match(http, /^Job API at http:\/\/127\.0\.0\.1:8020 answered with an error: 503/);
});

test("liveText words a job like a precomputed run, with catalog names", () => {
	const catalog = {
		products: [{ id: 180, name: "Motor vehicles" }],
		regions: [
			{ id: 1, name: "Europe" },
			{ id: 2, name: "Africa" },
		],
		consumers: [{ id: 198, name: "Manufacture of motor vehicles" }],
	};
	assert.equal(
		liveText(job, catalog),
		"Manufacture of motor vehicles in Africa required 20% less motor vehicles from Europe per unit of output",
	);
	const rise = { scenario: { model_details: [{ ...job.scenario.model_details[0], techChange: [5] }] } };
	assert.equal(liveText(rise, null), "#198 in #2 required 5% more #180 from #1 per unit of output");
	// the engine's own names: a sector prefix, and Total for everywhere
	const engine = {
		...catalog,
		regions: [{ id: 1, name: "Total" }, ...catalog.regions.slice(1)],
		consumers: [{ id: 198, name: "S: Motor vehicles" }],
	};
	assert.equal(liveText(job, engine), "Motor vehicles in Africa required 20% less motor vehicles per unit of output");
});

test("catalogue labels retain the meaning of long product names", () => {
	assert.equal(catalogName({ name: "S: Motor vehicles, trailers and semi-trailers" }), "Motor vehicles and trailers");
	assert.equal(
		catalogName({ name: "Basic iron and steel and of ferro-alloys and first products thereof" }),
		"Iron, steel and ferro-alloy products",
	);
	assert.equal(catalogName({ name: "Y: Final Consumption" }), "Final demand");
});

test("final-demand copy describes spending, including the origin and destination", () => {
	const demand = { scenario: { model_details: [{ ...job.scenario.model_details[0], consumedBy: [276] }] } };
	const catalog = {
		products: [{ id: 180, name: "Motor vehicles" }],
		regions: [
			{ id: 1, name: "Europe" },
			{ id: 2, name: "Africa" },
		],
		consumers: [{ id: 276, name: "Y: Final Consumption", final: true }],
	};
	assert.equal(liveText(demand, catalog), "final demand in Africa for motor vehicles from Europe fell by 20%");
	const zero = { scenario: { model_details: [{ ...demand.scenario.model_details[0], techChange: [0] }] } };
	assert.equal(liveText(zero, catalog), "final demand in Africa for motor vehicles from Europe changed by 0%");
});

test("liveFlows: the job's own baseline, and the change against it, in the page's layout", () => {
	// 2 countries, 1 section; the job lists indicators 3 then 5, the page 5 then 3
	const meta = { countries: ["A", "B"], sections: ["s"], indicators: [{ id: 5 }, { id: 3 }] };
	const flows = { shape: [2, 2, 1, 2], baseline: [1, 2, 3, 4, 10, 20, 30, 40], scenario: [1, 2, 3, 3, 10, 20, 30, 36] };
	const live = { result: { indicators: [{ id: 3 }, { id: 5 }], flows } };
	const { base, delta } = liveFlows(live, meta);
	assert.deepEqual([...base], [10, 20, 30, 40, 1, 2, 3, 4]);
	assert.deepEqual([...delta], [0, 0, 0, -4, 0, 0, 0, -1]);
	assert.equal(liveFlows(job, meta), null);
	assert.throws(
		() => liveFlows({ result: { ...live.result, flows: { ...flows, shape: [2, 3, 1, 3] } } }, meta),
		/2 × 3 × 1 × 3/,
	);
	assert.throws(() => liveFlows({ result: { indicators: [{ id: 3 }, { id: 7 }], flows } }, meta), /indicator 5/);
	const broken = { ...flows, scenario: [1, 2, 3, "x", 10, 20, 30, 36] };
	assert.throws(() => liveFlows({ result: { ...live.result, flows: broken } }, meta), /not a number/);
});

test("jobRun: a job's flows and provenance as the page's run shape, with the job API's wording", () => {
	const meta = { countries: ["A", "B"], sections: ["s"], indicators: [{ id: 5 }] };
	const flows = { shape: [1, 2, 1, 2], baseline: [1, 2, 3, 4], scenario: [1, 2, 3, 3] };
	const withFlows = { ...job, result: { ...job.result, flows } };
	const run = jobRun(withFlows, meta, "http://127.0.0.1:8020", "the clause");
	assert.equal(run.run, "live-abc123");
	assert.deepEqual([...run.base], [1, 2, 3, 4]);
	assert.deepEqual([...run.delta], [0, 0, 0, -1]);
	assert.equal(run.live.text, "the clause");
	assert.equal(Object.fromEntries(run.live.rows)["Job API"], "http://127.0.0.1:8020 · job abc123");
	assert.equal(run.live.source.status, LIVE_STATUS);
	assert.equal(jobRun(job, meta, "http://127.0.0.1:8020", "the clause"), null);
});

test("liveFlows: every producer, section and consumer lands in its own cell", () => {
	// 2 countries, 3 sections; the job lists indicators 3 then 5, the page only 5
	const meta = { countries: ["A", "B"], sections: ["s", "t", "u"], indicators: [{ id: 5 }] };
	const baseline = Array.from({ length: 24 }, (_, x) => x);
	const scenario = baseline.map((v) => 2 * v);
	const flows = { shape: [2, 2, 3, 2], baseline, scenario };
	const { base, delta } = liveFlows({ result: { indicators: [{ id: 3 }, { id: 5 }], flows } }, meta);
	assert.deepEqual([...base], baseline.slice(12));
	assert.deepEqual([...delta], baseline.slice(12));
	// indicator 5, producer B, section u, consumer A: on the wire ((1·2 + 1)·3 + 2)·2 + 0 = 22
	assert.equal(base[at(meta, 0, 1, 2, 0)], 22);
});

// The catalogue's order: each level in turn, as RaMa-Scene's tables list it.
const products = [
	{ id: 1, name: "Total", leaves: [0, 1, 2, 3] },
	{ id: 2, name: "Manufacturing", leaves: [1, 2, 3] },
	{ id: 3, name: "Fishing", leaves: [0] },
	{ id: 4, name: "Manufacture of basic metals", leaves: [2, 3] },
	{ id: 5, name: "Fishing, fish farms", leaves: [0] },
	{ id: 6, name: "Fish and other fishing products", leaves: [0] },
	{ id: 7, name: "Textiles", leaves: [1] },
	{ id: 8, name: "Iron and steel", leaves: [2] },
	{ id: 9, name: "Aluminium", leaves: [3] },
];
const outline = (tree) => tree.map((n) => `${"-".repeat(n.depth)}${n.item.id}`);

test("catalogTree nests each level under its parent and sorts siblings by name", () => {
	// Fishing's section, division and product hold the same leaf: the later one is the child
	assert.deepEqual(outline(catalogTree(products)), ["1", "-3", "--5", "---6", "-2", "--4", "---9", "---8", "--7"]);
	const consumers = [{ id: 276, name: "Y: Final Consumption", final: true, leaves: [0] }, ...products.slice(1, 3)];
	assert.deepEqual(outline(catalogTree(consumers)), ["276", "3", "2"]);
	// the job API's catalogue has no leaves: its order, flat
	assert.deepEqual(
		outline(
			catalogTree([
				{ id: 2, name: "B" },
				{ id: 1, name: "A" },
			]),
		),
		["2", "1"],
	);
});

test("filterTree keeps the matches and their parents, and marks the matches", () => {
	const tree = catalogTree(products);
	assert.equal(filterTree(tree, "  "), tree);
	const steel = filterTree(tree, "STEEL");
	assert.deepEqual(outline(steel), ["1", "-2", "--4", "---8"]);
	assert.deepEqual(
		steel.filter((n) => n.match).map((n) => n.item.id),
		[8],
	);
	assert.deepEqual(filterTree(tree, "nothing like this"), []);
});

test("rootNamed names a catalog's Total root for the pickers and leaves the rest as it is", () => {
	const regions = [
		{ id: 1, name: "Total", leaves: [0, 1] },
		{ id: 7, name: "Austria", leaves: [0] },
	];
	const named = rootNamed(regions, "World");
	assert.deepEqual(
		named.map((r) => r.name),
		["World", "Austria"],
	);
	assert.equal(regions[0].name, "Total");
	assert.deepEqual(rootNamed(undefined, "World"), []);
});

test("browser provenance lists one change per line, as the job API's does", () => {
	const [first] = job.scenario.model_details;
	const two = { duration_s: 1, scenario: { model_details: [first, { ...first, techChange: [5] }] } };
	const rows = Object.fromEntries(browserProvenance(two));
	assert.deepEqual(
		rows["Scenario parameters"].split("\n").map((l) => JSON.parse(l).techChange),
		[[-20], [5]],
	);
});
