import { expect, expectNoAxeViolations, test } from "./test.js";

const API = "http://127.0.0.1:8020";

// The custom-scenario form lives in What if…, folded under the run list, and on a
// phone in the selection sheet.
async function openLive(page) {
	await expect(page.locator(".mapc .rg")).toHaveCount(49);
	if (await page.locator("#live-run").isVisible()) return;
	await page.getByRole("button", { name: "What if…", exact: true }).first().click();
	const dock = page.locator(".dock .filters");
	if (await dock.isVisible()) await dock.click();
	await page.locator("#live-open").click();
	await expect(page.locator("#live-run")).toBeVisible();
}

function routeJob(page, done, onPost) {
	return Promise.all([
		page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog })),
		page.route(`${API}/jobs`, (route) => {
			onPost?.(route.request().postDataJSON());
			return route.fulfill({ json: { id: done.id, status: "queued" } });
		}),
		page.route(`${API}/jobs/${done.id}`, (route) => route.fulfill({ json: done })),
	]);
}

const catalog = {
	products: [{ id: 180, name: "Motor vehicles" }],
	regions: [
		{ id: 1, name: "Europe" },
		{ id: 2, name: "Africa" },
	],
	consumers: [{ id: 198, name: "Manufacture of motor vehicles" }],
	tech_change_percent: { min: -100, max: 1000 },
};

// A succeeded job, shaped as GET /jobs/{id} returns it. GHG in kg CO2 eq:
// Europe drops by 1e10 kg, which the panel shows as 10 Mt CO2-eq.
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
		indicators: [{ id: 5, name: "GHG emissions: Total", unit: "kg CO2 eq" }],
		results: {
			baseline: { 5: { Europe: 1e12, Africa: 5e11 } },
			scenario: { 5: { Europe: 9.9e11, Africa: 5e11 } },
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

test("the live panel runs one intervention and labels the result live", async ({ page }) => {
	let posted = null;
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => {
		posted = route.request().postDataJSON();
		return route.fulfill({ json: { id: job.id, status: "queued" } });
	});
	await page.route(`${API}/jobs/${job.id}`, (route) => route.fulfill({ json: job }));

	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toContainText("finished in 60.0 s");
	expect(posted).toEqual({ label: "custom scenario", model_details: job.scenario.model_details });

	await expect(page.locator("#live-label")).toHaveText("Results are computed by the job API.");
	await expect(page.locator("#live-job-headline")).toHaveText(
		"Summed over all regions, greenhouse gases would change by −10 Mt CO₂-eq (−0.67%) against the job’s own baseline of 1,500 Mt CO₂-eq.",
	);
	await expect(page.locator("#live-job-table tbody tr").first()).toContainText("−10 Mt CO₂-eq");
	await expect(page.locator("#live-provenance")).toContainText("computed by the job API");
	await expectNoAxeViolations(page);
});

// The same job with flows in the fixture's layout (3 indicators × 49 producers
// × 15 sections × 49 consumers, row-major, absolute): every country buys only
// from the United States (index 28), and the scenario cuts that by 20%. The
// precomputed fixture draws bands from elsewhere, so one band from the US alone
// shows the map is drawing the job's flows.
function flowsJob() {
	const N = 49;
	const S = 15;
	const cell = (i, c) => (i * N + 28) * S * N + c;
	const baseline = new Array(3 * N * S * N).fill(0);
	const scenario = new Array(3 * N * S * N).fill(0);
	for (let i = 0; i < 3; i++)
		for (let c = 0; c < N; c++) {
			baseline[cell(i, c)] = 1e10;
			scenario[cell(i, c)] = 8e9;
		}
	const indicators = [
		{ id: 5, name: "GHG emissions: Total", unit: "kg CO2 eq" },
		{ id: 3, name: "Employment: Total", unit: "1000 p" },
		{ id: 7, name: "DEU - Metal Ores - Total", unit: "kt" },
	];
	return {
		...job,
		result: {
			...job.result,
			indicators,
			flows: { shape: [3, N, S, N], axes: ["indicator", "producer", "section", "consumer"], baseline, scenario },
		},
	};
}

test("a live job's flows light the map, labelled live", async ({ page }) => {
	const done = flowsJob();
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => route.fulfill({ json: { id: done.id, status: "queued" } }));
	await page.route(`${API}/jobs/${done.id}`, (route) => route.fulfill({ json: done }));

	await page.goto(`?data=tests/fixture.json&api=${API}&mode=flows&scenario=steel-africa-20`);
	await expect(page.locator(".bands path").first()).toBeVisible();
	await expect(page.locator('.bands path:not([data-region="US"])')).not.toHaveCount(0);
	await openLive(page);
	await expect(page).toHaveURL(/scenario=steel-africa-20/);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await page.locator("#live-run").click();

	await expect(page.locator('.bands path[data-region="US"]')).toHaveCount(1);
	await expect(page.locator(".bands path")).toHaveCount(1);
	await expect(page.locator("#status .basis")).toContainText("computed by the job API");
	await expect(page.locator("#headline")).toContainText(
		"if Manufacture of motor vehicles in Africa required 20% less motor vehicles from Europe per unit of output:",
	);
	const dock = page.locator(".dock .filters");
	if (await dock.isVisible()) await dock.click();
	const change = page.getByRole("button", { name: "Change the scenario" });
	await change.focus();
	await page.keyboard.press("Enter");
	const scenarios = page.getByRole("radiogroup", { name: "Scenario" });
	await expect(scenarios.getByRole("radio").first()).toBeFocused();
	await expect(scenarios.getByRole("radio", { checked: true })).toHaveCount(0);
	await expect(page.locator(".gridpick")).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(change).toBeFocused();
	if (await dock.isVisible()) await page.keyboard.press("Escape");
	await page.locator(".sel-chip button").first().click();
	await page.locator("#tab-method").click();
	await expect(page.locator("#tp-method")).toContainText(`${API} · job ${done.id}`);
	await expectNoAxeViolations(page);
});

test("without flows in the job, the map keeps the precomputed run", async ({ page }) => {
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => route.fulfill({ json: { id: job.id, status: "queued" } }));
	await page.route(`${API}/jobs/${job.id}`, (route) => route.fulfill({ json: job }));

	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toContainText("finished in 60.0 s");
	await expect(page.locator("#status .basis")).toContainText("Published scenarios · not forecasts");
	await expect(page.locator('.bands path:not([data-region="US"])')).not.toHaveCount(0);
});

test("Details stays modal on a phone while the live panel is on the page", async ({ page, isMobile }) => {
	test.skip(!isMobile, "on a desktop the sidebar stays usable beside Details");
	await routeJob(page, job);
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	// the panel open in What if…, where its controls are in the tab order
	await openLive(page);
	if (isMobile) await page.keyboard.press("Escape");
	await page.getByRole("button", { name: /^Details for/ }).click();
	await expect(page.getByRole("dialog")).toBeVisible();
	let fromBody = false;
	for (let i = 0; i < 40; i++) {
		await page.keyboard.press("Tab");
		const where = await page.evaluate(() => ({
			inDialog: Boolean(document.activeElement?.closest("[role=dialog]")),
			body: document.activeElement === document.body,
			id: document.activeElement?.id,
		}));
		// past the dialog's last control the browser takes focus to the page itself; the next Tab must come back
		if (where.body && !fromBody) {
			fromBody = true;
			continue;
		}
		expect(where.inDialog, `Tab ${i + 1} reached #${where.id}`).toBe(true);
		fromBody = false;
	}
});

test("a live run never inherits the published calculation checks", async ({ page }) => {
	await routeJob(page, flowsJob());
	// the shipped data passes every check, so the page starts with checks passed
	await page.goto(`?api=${API}`);
	await expect(page.locator("#status .pill.ok")).toHaveCount(1);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await page.locator("#live-run").click();
	await expect(page.locator("#status .basis")).toContainText("computed by the job API");
	await expect(page.locator("#status .pill.ok")).toHaveCount(0);
	await expect(page.locator("#status .pill.live")).toHaveCount(1);
	await page.locator("#status .pill.live").click();
	await expect(page.locator("#basis-pop")).toContainText("Live job: not covered by checks");
	await page.getByRole("button", { name: "Method and checks" }).click();
	await expect(page.locator("#tab-method")).toHaveAttribute("aria-selected", "true");
	// the flow check covers the precomputed flows, not the job's
	await expect(page.locator("#checks")).toBeVisible();
	await expect(page.locator("#checks")).not.toContainText("flows the map draws");
	await expect(page.locator("#verification")).toContainText(
		"These checks cover the published scenarios, not the custom run on screen.",
	);
	await page.keyboard.press("Escape");
	// the basis popover names the job API, not the precomputed file, as the source
	await page.locator("#status .pill.basis").click();
	await expect(page.locator("#basis-pop")).toContainText("This run: computed by the job API");
	await expect(page.locator("#basis-pop")).toContainText(`${API} · job`);
	await expect(page.locator("#basis-pop")).not.toContainText("Generated");
	await page.keyboard.press("Escape");
	// back to a precomputed run: checks passed again
	await page.getByRole("button", { name: "Flows, 2011" }).first().click();
	await expect(page.locator("#status .pill.ok")).toHaveCount(1);
	await page.locator("#status .pill.ok").click();
	await page.getByRole("button", { name: "Method and checks" }).click();
	await expect(page.locator("#verification")).not.toContainText(
		"These checks cover the published scenarios, not the custom run on screen.",
	);
});

test("Escape in a picker's search box puts the focus back on its search button", async ({ page }) => {
	// a list of more than ten gets the search button
	const products = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, name: `Product ${i}` }));
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: { ...catalog, products } }));
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	const search = page.locator("#live-form .pick-s").first();
	await search.click();
	await expect(page.locator("#live-form .pick-q")).toBeFocused();
	await page.keyboard.type("Product 3");
	await page.keyboard.press("Escape");
	await expect(page.locator("#live-form .pick-q")).toHaveCount(0);
	await expect(search).toBeFocused();
	await expect(page.locator("#live-run")).toBeVisible();
});

test("the change field holds to the job API's range", async ({ page }) => {
	const posts = [];
	await routeJob(page, job, (body) => {
		posts.push(body);
	});
	// a range other than the page's own default, so the field must have read it from the catalog
	// (the route registered last answers first)
	await page.route(`${API}/catalog`, (route) =>
		route.fulfill({ json: { ...catalog, tech_change_percent: { min: -50, max: 50 } } }),
	);
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	const change = page.locator("#live-change");
	await expect(change).toHaveAttribute("min", "-50");
	await expect(change).toHaveAttribute("max", "50");
	await expect(page.locator("#live-change-h")).toContainText("(−50 to +50%)");
	await change.fill("-60");
	await page.locator("#live-run").click();
	expect(await change.evaluate((el) => el.validity.rangeUnderflow)).toBe(true);
	await change.fill("-20");
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toContainText("finished in");
	// only the in-range run was posted: the -60 click sent nothing
	expect(posts).toHaveLength(1);
	expect(posts[0].model_details[0].techChange).toEqual([-20]);
});

test("the live panel posts one model_details entry per lever", async ({ page }) => {
	let posted = null;
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => {
		posted = route.request().postDataJSON();
		return route.fulfill({ json: { id: job.id, status: "queued" } });
	});
	await page.route(`${API}/jobs/${job.id}`, (route) => route.fulfill({ json: job }));
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await page.getByRole("button", { name: "Add a change" }).click();
	await page.locator("#live-change-2").fill("5");
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toContainText("finished in");
	expect(posted.model_details.map((step) => step.techChange)).toEqual([[-20], [5]]);
});

test("an unreachable job API says so, and Try again reconnects", async ({ page }) => {
	await page.route(`${API}/catalog`, (route) => route.abort());
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await expect(page.locator(".mapc .rg")).toHaveCount(49);
	await page.getByRole("button", { name: "What if…", exact: true }).first().click();
	const dock = page.locator(".dock .filters");
	if (await dock.isVisible()) await dock.click();
	await page.locator("#live-open").click();
	await expect(page.locator("#live-state")).toContainText("Could not reach");
	await expect(page.locator("#live-form")).toBeHidden();
	await page.unroute(`${API}/catalog`);
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.locator("#live-retry").click();
	await expect(page.locator("#live-open")).toBeFocused();
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	await expect(page.locator("#live-run")).toBeEnabled();
});

test("a finished job is announced outside the selection, and a phone shows the result", async ({ page, isMobile }) => {
	await routeJob(page, flowsJob());
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	if (isMobile) {
		await expect(page.locator("#side")).toBeHidden();
		await expect(page.locator("#headline")).toBeFocused();
	}
	// in the accessibility tree, which the closed sheet's status line has left
	await expect(page.getByRole("status").filter({ hasText: "finished in" })).toHaveCount(1);
});

test("a failed job says why next to Run, as an alert", async ({ page }) => {
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => route.fulfill({ status: 503, json: { detail: "the engine is busy" } }));
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	await expect(page.getByRole("alert").filter({ hasText: "Job failed: 503: the engine is busy" })).toHaveCount(1);
	const run = await page.locator("#live-run").boundingBox();
	const state = await page.locator("#live-state").boundingBox();
	expect(state.y).toBeGreaterThan(run.y + run.height);
	expect(state.y - (run.y + run.height)).toBeLessThan(40);
	// Run stays focusable while the job runs, so focus is still on it
	await expect(page.locator("#live-run")).toBeFocused();
});

test("a job that finishes while Flows is shown leaves the reader in Flows", async ({ page, isMobile }) => {
	const done = flowsJob();
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => route.fulfill({ json: { id: done.id, status: "queued" } }));
	await page.route(`${API}/jobs/${done.id}`, async (route) => {
		await gate;
		await route.fulfill({ json: done });
	});
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	// a phone switches mode from the dock, under the sheet
	if (isMobile) await page.keyboard.press("Escape");
	const flows = page.getByRole("button", { name: "Flows, 2011" }).filter({ visible: true });
	await flows.click();
	release();
	await expect(page.locator("#live-state")).toContainText("What if… shows its flows");
	await expect(flows).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("button", { name: "What if…", exact: true }).filter({ visible: true }).click();
	await expect(page.locator('.bands path[data-region="US"]')).toHaveCount(1);
});

test("without the 2011 flows the live panel still runs a job", async ({ page }) => {
	await routeJob(page, flowsJob());
	await page.route("**/*.parquet", (route) => route.fulfill({ status: 404 }));
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await expect(page.locator("#empty")).toContainText("The embodied flows are not here.");
	await page.locator("#live-open").click();
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toContainText("Its flows are not on the map");
	await expect(page.locator("#live-job-table tbody tr").first()).toContainText("Europe");
	await expectNoAxeViolations(page);
});

test("on a phone Details starts under the header, however many rows it wraps to", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	await routeJob(page, flowsJob());
	// the shipped data has no synthetic banner above the header
	await page.goto(`?api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	// a live job's long basis takes its own row
	await expect(page.locator("#status .pill.live")).toBeVisible();
	await page.getByRole("button", { name: /^Details for/ }).click();
	await expect(page.getByRole("dialog")).toBeVisible();
	const header = await page.locator(".top").boundingBox();
	const panel = await page.locator(".pan").boundingBox();
	expect(panel.y).toBeGreaterThanOrEqual(header.y + header.height - 0.5);
});

test("small country changes can sum to a displayed change without naming a hotspot", async ({ page }) => {
	const done = flowsJob();
	const { baseline, scenario } = done.result.flows;
	baseline.fill(0);
	scenario.fill(0);
	for (let producer = 0; producer < 49; producer++)
		for (let consumer = 0; consumer < 49; consumer++) {
			const cell = producer * 15 * 49 + consumer;
			baseline[cell] = 1e9;
			scenario[cell] = 1e9 + 0.01;
		}
	await routeJob(page, done);
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	await expect(page.locator("#status .basis")).toContainText("computed by the job API");
	await expect(page.locator("#headline")).toContainText("a change of");
	await expect(page.locator("#headline")).not.toContainText("No change at the displayed precision");
	await expect(page.locator("#headline")).not.toContainText("largest change");
});

test("a new flow on a zero baseline has no percentage change", async ({ page }) => {
	const done = flowsJob();
	done.result.flows.baseline.fill(0);
	await routeJob(page, done);
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	await expect(page.locator("#status .basis")).toContainText("computed by the job API");
	await expect(page.locator("#headline")).toContainText("zero 2011 baseline");
	await expect(page.locator("#headline")).not.toContainText("(0%)");
});

test("?api= contacts the job API only once the form is set up", async ({ page }) => {
	let asked = 0;
	await page.route(`${API}/catalog`, (route) => {
		asked++;
		return route.fulfill({ json: catalog });
	});
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await expect(page.locator(".mapc .rg")).toHaveCount(49);
	await page.getByRole("button", { name: "What if…", exact: true }).first().click();
	await expect(page.locator("#live-title")).toBeAttached();
	expect(asked).toBe(0);
	await expect(page.locator(".live-card small")).toHaveText(`Calculated by the job API at ${API}`);
	await openLive(page);
	await expect(page.locator("#live-state")).toHaveText(`Connected to ${API}.`);
	expect(asked).toBe(1);
});

test("Cancel stops waiting for a job-API run", async ({ page }) => {
	await page.route(`${API}/catalog`, (route) => route.fulfill({ json: catalog }));
	await page.route(`${API}/jobs`, (route) => route.fulfill({ json: { id: "slow", status: "queued" } }));
	await page.route(`${API}/jobs/slow`, (route) => route.fulfill({ json: { id: "slow", status: "running" } }));
	await page.goto(`?data=tests/fixture.json&api=${API}`);
	await openLive(page);
	await page.locator("#live-run").click();
	await expect(page.locator("#live-state")).toHaveText("Job slow: running…");
	await page.locator("#live-cancel").click();
	await expect(page.locator("#live-state")).toContainText("Cancelled. The job API may still finish the job");
	await expect(page.locator("#live-run")).toHaveText("Run scenario");
	await expect(page.locator("#live-run")).toBeFocused();
});
