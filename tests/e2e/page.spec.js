import { headlineFigures } from "../../scripts/og-headline.js";
import { expect, expectNoAxeViolations, mapAtRest, test } from "./test.js";

const FIXTURE = "?data=tests/fixture.json";
// the featured runs' sentences, as the run cards and the headline show them
const CONSTRUCTION = "European final demand for construction work fell by 20%";
const STEEL_AP = /Asia-Pacific required 20% less basic iron/i;

// the web fonts too: a layout check measured in a fallback font passes or fails by chance
const fontsIn = (page) => page.evaluate(() => document.fonts.ready.then(() => {}));
async function ready(page) {
	await expect(page.locator(".mapc .rg")).toHaveCount(49);
	await fontsIn(page);
}

// On a phone the selection lives in a bottom sheet opened from the dock, which
// shows once the data is in; on a wider screen it is the sidebar.
async function openSelection(page) {
	const dock = page.locator(".dock .filters");
	await expect(dock.or(page.locator("#side")).filter({ visible: true }).first()).toBeVisible();
	if (await dock.isVisible()) {
		await dock.click();
		await expect(page.locator("#side")).toBeVisible();
	}
}

test("synthetic data renders the map, sentence and method under a banner", async ({ page }) => {
	await page.goto(FIXTURE);
	await expect(page.locator("#banner")).toHaveText("SYNTHETIC TEST DATA: NOT A RESULT");
	await ready(page);
	await expect(page.locator("#headline")).toContainText("Germany");
	await expect(page.locator(".bands path").first()).toBeVisible();
	await expectNoAxeViolations(page);
	await expect(page.locator("#status .pill.ok")).toHaveCount(0);
	await page.getByRole("button", { name: /Checks unavailable: test data/ }).click();
	await page.getByRole("button", { name: "Method and checks" }).click();
	await expect(page.locator("#tab-method")).toHaveAttribute("aria-selected", "true");
	await expect(page.locator("#provenance dt").first()).toHaveText("data_kind", { useInner: true });
});

test("the synthetic banner never covers the header, and Details opens below both", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	const box = async (s) => page.locator(s).evaluate((e) => e.getBoundingClientRect().toJSON());
	// on a phone the page scrolls, and the header sticks under the banner
	await page.evaluate(() => window.scrollTo(0, 400));
	const banner = await box("#banner");
	const header = await box(".top");
	expect(header.top).toBeGreaterThanOrEqual(banner.bottom - 0.5);
	await page.getByRole("button", { name: /^Details for/ }).click();
	await expect(page.locator(".sk .lk").first()).toBeVisible();
	expect((await box(".pan")).top).toBeGreaterThanOrEqual((await box(".top")).bottom - 0.5);
});

test("What if… leads with the world's change, the same figure the run list gives", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	const world = page.locator(".wstrip .world");
	await expect(world).toContainText("World total");
	await expect(world).toContainText("all countries and industries");
	const figure = (await world.locator(".kv").textContent()).split(/[A-Za-z]/)[0].trim();
	await openSelection(page);
	// the run list's "world −x Mt" for the chosen run
	await expect(page.locator(".run.chosen:not(.live-card)")).toContainText(`world ${figure}`);
	// the region split still names the selected country and keeps its five cells
	await expect(page.locator(".regions .gl")).toContainText("’s change, by where emissions are released");
	await expect(page.locator(".kpis.k5 .kpi")).toHaveCount(5);
});

test("What if… loads a run, keeps it in the URL and survives a reload", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await page.getByRole("button", { name: "What if…", exact: true }).click();
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: CONSTRUCTION }).click();
	await expect(page).toHaveURL(/mode=whatif/);
	await expect(page).toHaveURL(/scenario=construction-demand-europe/);
	await expect(page.locator("#headline")).toContainText(CONSTRUCTION);
	await expect(page.locator(".kpis.k5 .kpi")).toHaveCount(5);
	await expect(page.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");
	await expectNoAxeViolations(page);
	// the run list folds to the chosen run, and stays folded after a reload
	await expect(page.locator(".run.chosen:not(.live-card)")).toContainText(CONSTRUCTION);
	await page.reload();
	await ready(page);
	await openSelection(page);
	await expect(page.locator(".run.chosen:not(.live-card)")).toContainText(CONSTRUCTION);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await expect(page.getByRole("radio", { name: CONSTRUCTION })).toHaveAttribute("aria-checked", "true");
});

test("the industry rail, country box and direction drive the sentence and the URL", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await openSelection(page);
	const rail = page.getByRole("group", { name: "Industry sections" });
	await rail.getByRole("button", { name: /^Manufacturing/ }).click();
	await expect(page.locator("#headline")).toContainText("through manufacturing");
	await expect(page).toHaveURL(/sections=3(&|$)/);
	// the rail is one Tab stop; arrows move inside it
	await page.keyboard.press("ArrowDown");
	await expect(rail.getByRole("button", { name: /^Electricity/ })).toBeFocused();
	const box = page.getByRole("combobox", { name: "Country" });
	await box.fill("Fra");
	await box.press("Enter");
	await expect(page).toHaveURL(/region=FR/);
	await expect(page.locator("#headline")).toContainText("France");
	await page.getByRole("button", { name: "Production", exact: true }).click();
	await expect(page).toHaveURL(/dir=out/);
	await expect(page.locator("#headline")).toContainText("France released");
});

test("Details opens the Sankey and the table, and Escape closes it", async ({ page, isMobile }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await page.getByRole("button", { name: /^Details for/ }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.locator(".sk .lk").first()).toBeVisible();
	if (isMobile) {
		// on a phone the panel covers the page and is modal: Tab cycles inside it, with one stop
		// on the browser's own controls (the body) between rounds, and never reaches the page
		for (let i = 0; i < 8; i++) {
			await page.keyboard.press("Tab");
			const inside = await page.evaluate(
				() => document.activeElement === document.body || Boolean(document.activeElement?.closest("[role=dialog]")),
			);
			expect(inside, `Tab ${i + 1}`).toBe(true);
		}
	} else {
		// beside it, the sidebar stays usable and the panel follows the selection
		await page.getByRole("button", { name: "Production", exact: true }).click();
		await expect(dialog).toBeVisible();
		await expect(page).toHaveURL(/dir=out/);
	}
	await page.locator("#tab-table").click();
	await expect(page.locator("#flows-table tbody tr").first()).toBeVisible();
	await expect(page).toHaveURL(/panel=table/);
	await expectNoAxeViolations(page);
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	// focus comes back to the control that opened it, not to the page top
	await expect(page.getByRole("button", { name: /^Details for/ })).toBeFocused();
});

test("the Sankey's industry labels stay clear of the region columns in both directions", async ({ page }) => {
	for (const dir of ["in", "out", "world-in", "world-out"]) {
		await page.goto(
			`?panel=sankey${dir.endsWith("out") ? "&dir=out" : ""}${dir.startsWith("world") ? "&region=world" : ""}`,
		);
		await expect(page.locator(".sk .lk").first()).toBeVisible();
		await fontsIn(page);
		const hits = await page.locator(".sk").evaluate((svg) => {
			const r = (e) => e.getBoundingClientRect();
			const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
			// the region nodes: the slate rects of the two outer columns
			const nodes = [...svg.querySelectorAll('rect[fill="var(--slate)"]')].map(r);
			return [...svg.querySelectorAll("text.halo")]
				.filter((t) => nodes.some((n) => over(r(t), n)))
				.map((t) => t.textContent);
		});
		expect(hits, `dir=${dir}`).toEqual([]);
	}
});

test("each of the sentence's controls has its visible text in its name", async ({ page }) => {
	for (const q of ["", "&dir=out", "&indicator=3", "&mode=whatif&scenario=cement-in-construction"]) {
		await page.goto(FIXTURE + q);
		await ready(page);
		const toks = await page
			.locator(".hl .tok")
			.evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute("aria-label")]));
		expect(toks.length).toBeGreaterThan(0);
		for (const [text, label] of toks) expect(label, q).toContain(text);
	}
});

test("the possessive sits on the country's underline", async ({ page }) => {
	for (const q of ["", "&mode=whatif&scenario=cement-in-construction"]) {
		await page.goto(FIXTURE + q);
		await ready(page);
		const { text, under } = await page
			.locator("#headline .u")
			.first()
			.evaluate((u) => {
				const tok = u.querySelector(".tok").getBoundingClientRect();
				const walk = document.createTreeWalker(u, NodeFilter.SHOW_TEXT);
				let node = walk.nextNode();
				while (node && !node.textContent.includes("\u2019")) node = walk.nextNode();
				const r = document.createRange();
				r.selectNodeContents(node);
				const g = r.getBoundingClientRect();
				return { text: node.textContent, under: g.left >= tok.left - 0.5 && g.right <= tok.right + 0.5 };
			});
		expect(text).toContain("\u2019s");
		expect(under, `${q}: the ’s under the token`).toBe(true);
	}
});

test("the shipped results render without the synthetic banner", async ({ page }) => {
	await page.goto("");
	await ready(page);
	await expect(page.locator("#banner")).toBeHidden();
	await expect(page.locator("#headline")).toContainText("Germany’s consumption was linked to");
	await expect(page.locator(".pill.ok")).toHaveCount(1); // hidden, not removed, on a phone
	// on a phone the link sits in the closed selection sheet
	await expect(page.getByRole("link", { name: "Source code on GitHub", includeHidden: true }).first()).toHaveAttribute(
		"href",
		"https://github.com/simonvanlierde/ramascene-explorer",
	);
	await expect(page.locator(".brand .by")).toHaveText("by Simon van Lierde");
	// the brand is the page's h1; the sentence is the heading under it
	await expect(page.locator("h2#headline")).toHaveCount(1);
	await expectNoAxeViolations(page);
});

test("the globe draws Germany's bands from Britain and Italy, not from its close neighbours", async ({ page }) => {
	await page.goto("?map=globe");
	await ready(page);
	for (const code of ["GB", "IT"]) await expect(page.locator(`.bands path[data-region="${code}"]`)).toHaveCount(1);
	for (const code of ["NL", "BE", "AT"])
		await expect(page.locator(`.bands path[data-region="${code}"]`)).toHaveCount(0);
});

// Malta is too small for the 110m outlines, so only its anchor places the ring and bands
test("Malta, which has no outline, still gets its ring and bands", async ({ page }) => {
	await page.goto("?region=MT");
	await ready(page);
	await expect(page.locator("circle.ring")).toHaveCount(1);
	await expect(page.locator(".bands path").first()).toBeVisible();
});

test("once the map stops moving it draws the full outlines", async ({ page }) => {
	// a moving map draws thinned outlines; the globe it settles on must match one opened directly
	const outlines = () => page.locator(".mapc .rg").evaluateAll((ps) => ps.map((p) => p.getAttribute("d")).join(""));
	await page.goto("?map=globe");
	await ready(page);
	await expect.poll(outlines).not.toBe("");
	const atRest = await outlines();
	await page.goto("");
	await ready(page);
	await page.getByRole("button", { name: "Globe" }).click();
	await expect.poll(outlines).toBe(atRest);
});

test("a zoom button step draws the full outlines straight away", async ({ page }) => {
	// the thinned outlines are for continuous movement; one step must not pop from thin to full
	const outlines = () => page.locator(".mapc .rg").evaluateAll((ps) => ps.map((p) => p.getAttribute("d")).join(""));
	await page.goto("");
	await ready(page);
	const whole = await outlines();
	await page.getByRole("button", { name: "Zoom in" }).click();
	await expect.poll(outlines).not.toBe(whole);
	// the next frame after the click, before the 150 ms settle
	const next = await page.evaluate(() => {
		document.querySelector('button[aria-label="Zoom out"]').click();
		return new Promise((done) =>
			requestAnimationFrame(() =>
				done([...document.querySelectorAll(".mapc .rg")].map((p) => p.getAttribute("d")).join("")),
			),
		);
	});
	expect(next === whole, "zoomed back out, the full outlines in the next frame").toBe(true);
});

test("a click on a country selects it on the flat map, the zoomed map and the globe", async ({ page }) => {
	for (const [url, zoomIn] of [
		["", 0],
		["", 2],
		["?map=globe", 0],
	]) {
		await page.goto(url);
		await ready(page);
		for (let i = 0; i < zoomIn; i++) await page.getByRole("button", { name: "Zoom in" }).click();
		await page.locator('.rg[data-region="ES"]').click();
		await expect(page).toHaveURL(/region=ES/);
	}
});

test("the country picker puts exact codes and aliases ahead of name fragments", async ({ page, hasTouch }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await openSelection(page);
	const box = page.getByRole("combobox", { name: "Country" });
	const options = page.getByRole("listbox", { name: "Countries and regions" }).getByRole("option");

	await box.fill("ch");
	await expect(options.first()).toHaveText("SwitzerlandCH");
	await box.press("Enter");
	await expect(page).toHaveURL(/region=CH/);

	await box.fill("U.K.");
	await expect(options.first()).toHaveText("United KingdomGB");
	if (hasTouch) await options.first().tap();
	else await options.first().click();
	await expect(page).toHaveURL(/region=GB/);

	await box.fill("Atlantis");
	await expect(options.first()).toContainText("Try a country name or code");
	await box.press("Escape");
	await expect(box).toHaveValue("United Kingdom");
	await expect(box).toHaveAttribute("aria-expanded", "false");
	await expect(box).toBeFocused();
	await box.click();
	await expect(box).toHaveAttribute("aria-expanded", "true");
	await expectNoAxeViolations(page);
});

for (const { key, query, restored } of [
	{ key: "Enter", query: "ch", restored: "Switzerland" },
	{ key: "Escape", query: "Atlantis", restored: "Germany" },
]) {
	test(`typing after ${key} replaces the restored country name`, async ({ page }) => {
		await page.goto(FIXTURE);
		await ready(page);
		await openSelection(page);
		const box = page.getByRole("combobox", { name: "Country" });
		await box.fill(query);
		await box.press(key);
		await expect(box).toBeFocused();
		await expect(box).toHaveValue(restored);
		await page.keyboard.type("FR");
		await expect(box).toHaveValue("FR");
		await box.press("Enter");
		await expect(page).toHaveURL(/region=FR/);
	});
}

test("changing scenarios focuses the current radio and Escape returns to Change", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=construction-demand-europe`);
	await ready(page);
	await openSelection(page);
	const change = page.getByRole("button", { name: "Change the scenario" });
	await change.focus();
	await change.press("Enter");
	const selected = page.getByRole("radio", { name: CONSTRUCTION });
	await expect(selected).toBeFocused();
	await selected.press("Escape");
	await expect(change).toBeFocused();
	await expect(page.locator("#run-list")).toHaveCount(0);
	await expect(page).toHaveURL(/scenario=construction-demand-europe/);
});

test("a click on the already-selected country opens the Sankey panel", async ({ page }) => {
	await page.goto(`${FIXTURE}&region=ES`);
	await ready(page);
	await page.locator('.rg[data-region="ES"]').click();
	await expect(page.locator("#tab-sankey")).toHaveAttribute("aria-selected", "true");
});

test("the globe turns to a country picked in the country box", async ({ page }) => {
	await page.goto("?map=globe");
	await ready(page);
	await openSelection(page);
	const box = page.getByRole("combobox", { name: "Country" });
	await box.fill("Japan");
	await box.press("Enter");
	await expect(page).toHaveURL(/region=JP/);
	// Japan sits on the far side of a globe facing Germany; the ring shows once it has turned
	await expect(page.locator("circle.ring")).toHaveAttribute("opacity", "1");
});

test("zooming the flat map in on Germany makes room for the band from Italy", async ({ page }) => {
	await page.goto("?map=flat");
	await ready(page);
	const band = (code) => page.locator(`.bands path[data-region="${code}"]`);
	await expect(band("IT")).toHaveCount(0);
	for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
	for (const code of ["GB", "IT"]) await expect(band(code)).toHaveCount(1);
	// the buttons zoom toward the selection, so it stays on the map
	const box = await page.locator("svg.map").boundingBox();
	const cx = Number(await page.locator("circle.ring").getAttribute("cx"));
	const cy = Number(await page.locator("circle.ring").getAttribute("cy"));
	expect(cx > 0 && cx < box.width && cy > 0 && cy < box.height).toBe(true);
	await expectNoAxeViolations(page);
	for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom out" }).click();
	await expect(band("IT")).toHaveCount(0);
});

test("a zoomed view is kept in the link and opens on the same place", async ({ page }) => {
	await page.goto("?map=flat");
	await ready(page);
	for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
	await expect(page).toHaveURL(/zoom=8,-?[\d.]+,-?[\d.]+/);
	const cx = Number(await page.locator("circle.ring").getAttribute("cx"));
	await page.reload();
	await ready(page);
	await expect(page.locator('.bands path[data-region="IT"]')).toHaveCount(1);
	await expect(async () => {
		expect(Math.abs(Number(await page.locator("circle.ring").getAttribute("cx")) - cx)).toBeLessThan(8);
	}).toPass();
	await page.getByRole("button", { name: "Globe" }).click();
	await expect(page).not.toHaveURL(/zoom=/);
});

test("the scroll wheel zooms the map about the pointer", async ({ page, isMobile }) => {
	test.skip(isMobile, "phones pinch; Playwright has no pinch gesture");
	await page.goto("");
	await ready(page);
	const box = await page.locator("svg.map").boundingBox();
	const ring = page.locator("circle.ring");
	const [cx, cy] = [Number(await ring.getAttribute("cx")), Number(await ring.getAttribute("cy"))];
	await page.mouse.move(box.x + cx, box.y + cy);
	await page.mouse.wheel(0, -600);
	await expect(page.locator('.bands path[data-region="IT"]')).toHaveCount(1);
	// the point under the pointer stays put, to the pixel rounding of the mouse
	expect(Math.abs(Number(await ring.getAttribute("cx")) - cx)).toBeLessThan(5);
});

test("in the scrolling layout the wheel scrolls the page, not the map", async ({ page, isMobile }) => {
	test.skip(isMobile, "a phone has no wheel");
	await page.setViewportSize({ width: 700, height: 800 });
	await page.goto("");
	await ready(page);
	const box = await page.locator("svg.map").boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 300);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
	await page.mouse.wheel(0, -300);
	// the page scrolled back up, so the wheel event was handled and did not zoom
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await expect(page).not.toHaveURL(/zoom=/);
});

test("Reset zoom shows once zoomed and returns to the whole map", async ({ page }) => {
	await page.goto("");
	await ready(page);
	await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Zoom out" })).toHaveAttribute("aria-disabled", "true");
	await page.getByRole("button", { name: "Zoom in" }).click();
	await expect(page).toHaveURL(/zoom=/);
	await page.getByRole("button", { name: "Reset zoom" }).click();
	await expect(page.getByRole("button", { name: "Zoom in" })).toBeFocused();
	await expect(page).not.toHaveURL(/zoom=/);
	await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveCount(0);
});

test("no flow label sits under the controls, the legend or the selected country's ring on the map", async ({
	page,
}) => {
	for (const url of ["", "?region=CN", "?region=BR&map=globe&zoom=2", "?region=CN&zoom=2.5,105,32"]) {
		await page.goto(url);
		await ready(page);
		await mapAtRest(page);
		const clash = await page.evaluate(() => {
			const boxes = [...document.querySelectorAll(".mtl, .mtr, .mzm, .lg, .mnote, .ring")]
				.map((e) => e.getBoundingClientRect())
				.filter((b) => b.width);
			const over = (a, b) => !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
			return [...document.querySelectorAll(".lbls text")]
				.filter((t) => boxes.some((b) => over(t.getBoundingClientRect(), b)))
				.map((t) => t.textContent);
		});
		expect(clash, url || "default view").toEqual([]);
	}
});

test("jobs are never 'released': the cards, legend and table take the indicator's word", async ({ page }) => {
	await page.goto("?mode=whatif&indicator=3");
	await ready(page);
	await expect(page.locator(".kpis.k5")).toContainText("Jobs in Europe");
	await expect(page.locator(".kpis.k5")).not.toContainText("Released");
	await page.goto("?indicator=3");
	await ready(page);
	await expect(page.locator(".lg .lt")).toHaveText("Jobs here that make what Germany consumes");
});

test("a refused data path falls back to the default and says so", async ({ page }) => {
	await page.goto("?data=../secret.json");
	await expect(page.locator("#status .fail")).toHaveText("ignored data=../secret.json");
	await expect(page.locator("#banner")).toBeHidden();
});

test("a phone puts the content first and the selection in a sheet", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	await page.goto(FIXTURE);
	await ready(page);
	await expect(page.locator("#side")).toBeHidden();
	await page.locator(".dock .filters").click();
	const done = page.getByRole("button", { name: "Done" });
	await expect(done).toBeFocused();
	await expectNoAxeViolations(page);
	// the sheet covers most of the page: Tab never reaches a control under it (WCAG 2.4.11)
	const under = [];
	for (let i = 0; i < 60; i++) {
		await page.keyboard.press("Tab");
		const at = await page.evaluate(() => {
			const el = document.activeElement;
			return el === document.body || document.getElementById("side").contains(el) ? null : el.outerHTML.slice(0, 80);
		});
		if (at) under.push(at);
	}
	expect(under).toEqual([]);
	await done.focus();
	await page.keyboard.press("Escape");
	await expect(page.locator("#side")).toBeHidden();
	await expect(page.locator(".dock .filters")).toBeFocused();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
	expect(overflow).toBe(0);
});

test("a quick switch to What if… shows every band, unmasked", async ({ page, isMobile }) => {
	test.skip(isMobile, "the sidebar's mode switch");
	await page.goto(FIXTURE);
	await ready(page);
	await mapAtRest(page);
	// a new question starts the bands' reveal; What if… within its 0.8 s must not freeze it
	const side = page.locator("#side");
	await side.getByRole("button", { name: "Production", exact: true }).click();
	await side.getByRole("button", { name: "What if…", exact: true }).click();
	await expect(page.locator("svg.map g.bands")).not.toHaveAttribute("mask");
});

test("the honesty notes stay on screen: Published scenarios · not forecasts, and 'would have'", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	await expect(page.locator(".pill.basis")).toContainText("2011 · Published scenarios · not forecasts");
	await expect(page.locator("#headline")).toContainText("In the 2011 economy, if");
	await expect(page.locator("#headline")).toContainText("would have");
});

test("on a tablet the caveat stays whole in the top bar", async ({ page, isMobile }) => {
	test.skip(isMobile, "tablet widths");
	for (const width of [761, 800, 860]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("");
		await ready(page);
		const cut = await page.locator(".pill.basis").evaluate((pill) => {
			const cav = pill.querySelector(".cav").getBoundingClientRect();
			const box = pill.getBoundingClientRect();
			return pill.scrollWidth > pill.clientWidth || cav.right > box.right || box.right > innerWidth;
		});
		expect(cut, `${width} px`).toBe(false);
		await expect(page.locator(".pill.basis .cav")).toHaveText("Published scenarios · not forecasts");
	}
});

test("on a tablet What if… fits: the world's change on its own row, every region cell whole", async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, "tablet widths");
	for (const width of [761, 800, 950]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("?mode=whatif");
		await ready(page);
		await expect(page.locator(".regions .kpi")).toHaveCount(5);
		const fit = await page.evaluate(() => ({
			page: document.documentElement.scrollWidth <= innerWidth,
			cells: [...document.querySelectorAll(".regions .kpi")].every((c) => c.scrollWidth <= c.clientWidth),
			ownRow:
				document.querySelector(".wstrip .world").getBoundingClientRect().bottom <=
				document.querySelector(".regions").getBoundingClientRect().top,
		}));
		expect(fit, `${width} px`).toEqual({ page: true, cells: true, ownRow: true });
	}
});

test("the sentence never runs into the number strip, however short the window", async ({ page, isMobile }) => {
	test.skip(isMobile, "the scrolling phone layout stacks them");
	for (const [width, height, q] of [
		[768, 1024, ""],
		[800, 900, "&indicator=3"],
		[1000, 1000, "&indicator=3"],
		[1280, 700, ""],
	]) {
		await page.setViewportSize({ width, height });
		await page.goto(`?mode=whatif${q}`);
		await ready(page);
		// the What if strip renders once the run is in, which can be a frame after ready
		await expect(page.locator(".wstrip")).toBeVisible();
		const gap = await page.evaluate(
			() =>
				document.querySelector(".wstrip").getBoundingClientRect().top -
				document.querySelector("#headline").getBoundingClientRect().bottom,
		);
		expect(gap, `${width}×${height}${q}`).toBeGreaterThanOrEqual(0);
	}
});

test("on a tablet the header never runs off the side", async ({ page, isMobile }) => {
	test.skip(isMobile, "tablet widths");
	for (const q of ["", FIXTURE, "?data=../secret.json"]) {
		await page.setViewportSize({ width: 900, height: 800 });
		await page.goto(q);
		await expect(page.locator(".pill.basis")).toBeVisible();
		await fontsIn(page);
		const bad = [];
		for (let width = 855; width <= 900; width++) {
			await page.setViewportSize({ width, height: 800 });
			const r = await page.evaluate(() => {
				const right = Math.max(...[...document.querySelectorAll(".top *")].map((e) => e.getBoundingClientRect().right));
				const pill = document.querySelector(".pill.basis");
				const cav = pill.querySelector(".cav").getBoundingClientRect();
				return { over: right > innerWidth + 0.5, cut: cav.right > pill.getBoundingClientRect().right + 0.5 };
			});
			if (r.over || r.cut) bad.push(`${width} px ${JSON.stringify(r)}`);
		}
		expect(bad, q || "shipped data").toEqual([]);
	}
});

test("refused data and api links keep their pills whole, and the header stays on screen", async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, "tablet and desktop widths");
	for (const width of [768, 1024, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("?data=https://example.com/x.json&api=http://example.com");
		await expect(page.locator(".pill.basis")).toBeVisible();
		await fontsIn(page);
		await expect(page.locator("#status .fail")).toHaveText([
			"ignored data=https://example.com/x.json",
			"ignored api=http://example.com",
		]);
		const r = await page.evaluate(() => ({
			cut: [...document.querySelectorAll("#status .fail")]
				.filter((p) => p.scrollWidth > p.clientWidth || p.getBoundingClientRect().right > innerWidth)
				.map((p) => p.textContent),
			over:
				Math.max(...[...document.querySelectorAll(".top *")].map((e) => e.getBoundingClientRect().right)) >
				innerWidth + 0.5,
		}));
		expect(r, `${width} px`).toEqual({ cut: [], over: false });
	}
});

test("the selected country's Sankey label keeps a space before its amount", async ({ page, isMobile }) => {
	await page.goto("?panel=sankey");
	const me = page.locator(".sk text.me");
	await expect(me).toHaveCount(1);
	if (isMobile) {
		// on a phone the amount sits on its own tspan line below the country name
		await expect(me.locator("tspan")).toHaveCount(1);
		await expect(me.locator("tspan")).toHaveText(/^\d/);
	} else {
		await expect(me.locator("tspan")).toHaveCount(0);
		await expect(me).toHaveText(/^Germany \d/);
	}
});

test("the table and the Sankey give every value in the caption's unit", async ({ page }) => {
	await page.goto("?panel=table&indicator=3");
	await expect(page.locator("#flows-table caption")).toContainText("million jobs");
	// the rows come largest first, so the numbers shown must never go up
	const values = await page
		.locator("#flows-table tbody td.num:nth-of-type(1)")
		.evaluateAll((tds) => tds.map((td) => Number(td.textContent.replace(/[^0-9.e−-]/g, "").replace(/−/g, "-"))));
	expect(values.length).toBeGreaterThan(5);
	const rises = values.flatMap((v, i) => (i && v > values[i - 1] ? [`${values[i - 1]} → ${v}`] : []));
	expect(rises).toEqual([]);
});

test("in What if… the headline and the region cells are named in the words they show", async ({ page }) => {
	const words = (t) =>
		t
			.replace(/₂/g, "2")
			.replace(/[^\p{L}\p{N}%+−]+/gu, " ")
			.trim()
			.toLowerCase();
	for (const q of ["", "&dir=out", "&indicator=3", "&indicator=3&dir=out", "&indicator=7&dir=out"]) {
		await page.goto(`?mode=whatif${q}`);
		await ready(page);
		await expect(page.locator(".wstrip")).toBeVisible();
		const h = page.locator("#headline");
		expect(words(await h.getAttribute("aria-label")), `headline ${q}`).toBe(words(await h.textContent()));
		const where = (await page.locator(".regions .gl").textContent()).match(/by where (.*?) \(/)[1];
		expect(await page.locator(".kpis.k5").getAttribute("aria-label"), `regions ${q}`).toMatch(
			new RegExp(`where ${where}$`),
		);
	}
});

test("the link preview card takes Germany's figures from the headline, not the page around it", async ({ page }) => {
	await page.goto("?region=DE");
	await ready(page);
	const { place, year, share } = await headlineFigures(page);
	expect({ place, year }).toEqual({ place: "Germany", year: "2011" });
	await expect(page.locator("#headline")).toContainText(`${share}%`);
});

test("the sentence's heading is named by its plain text, not its controls' labels", async ({ page }) => {
	await page.goto("");
	await ready(page);
	await expect(page.getByRole("heading", { level: 2, name: /^Germany’s consumption was linked to/ })).toBeVisible();
	expect(await page.locator("#headline").getAttribute("aria-label")).not.toContain("Change");
});

test("on a phone the Sankey's labels stay inside it and clear of each other", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	const views = ["", "&dir=out", "&region=US", "&region=GB&dir=out&indicator=7", "&region=GB&indicator=3"];
	for (const width of [320, 360, 375])
		for (const q of views) {
			await page.setViewportSize({ width, height: 812 });
			await page.goto(`?panel=sankey${q}`);
			await expect(page.locator(".sk .lk").first()).toBeVisible();
			await fontsIn(page);
			const bad = await page.locator(".sk").evaluate((svg) => {
				const s = svg.getBoundingClientRect();
				const box = { left: Math.max(0, s.left), right: Math.min(innerWidth, s.right) };
				const texts = [...svg.querySelectorAll("text")].map((t) => [t.textContent, t.getBoundingClientRect()]);
				const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
				const out = texts
					.filter(([, r]) => r.left < box.left - 0.5 || r.right > box.right + 0.5)
					.map(([t]) => `outside: ${t}`);
				for (let i = 0; i < texts.length; i++)
					for (let j = i + 1; j < texts.length; j++)
						if (over(texts[i][1], texts[j][1])) out.push(`${texts[i][0]} / ${texts[j][0]}`);
				return out;
			});
			expect(bad, `${width} px ${q || "dir=in"}`).toEqual([]);
		}
});

test("on a phone the header keeps two rows; the theme toggle and source link sit in the sheet", async ({
	page,
	isMobile,
}) => {
	test.skip(!isMobile, "phone layout only");
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto("");
	await ready(page);
	expect((await page.locator(".top").boundingBox()).height).toBeLessThan(100);
	await expect(page.locator(".pill.basis .cav")).toBeVisible();
	await openSelection(page);
	await expect(page.locator("#side").getByRole("button", { name: "Dark theme" })).toBeVisible();
	await expect(page.locator("#side").getByRole("link", { name: "Source code on GitHub" })).toBeVisible();
});

test("on a wide screen the header works while Details is open, and Escape in the basis note leaves Details open", async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, "on a phone Details is modal, so the header is inert behind it");
	await page.goto("?panel=sankey");
	await ready(page);
	const details = page.locator(".pan.on");
	await expect(details).toBeVisible();
	const dark = page.getByRole("button", { name: "Dark theme" });
	const before = await dark.getAttribute("aria-pressed");
	await dark.click();
	await expect(dark).not.toHaveAttribute("aria-pressed", before);
	await page.locator("#status .pill.basis").click();
	const pop = page.getByRole("dialog", { name: "Where these numbers come from" });
	await expect(pop).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(pop).toHaveCount(0);
	await expect(details).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(details).toHaveCount(0);
});

test("the basis pill says where the numbers come from, and Escape returns to it", async ({ page }) => {
	await page.goto("");
	await ready(page);
	const pill = page.locator("#status .pill.basis");
	await pill.click();
	const pop = page.getByRole("dialog", { name: "Where these numbers come from" });
	await expect(pop).toBeVisible();
	await expect(pill).toHaveAttribute("aria-expanded", "true");
	await expect(pop).toContainText("doi:10.5281/zenodo.3533196");
	await expect(pop).toContainText("Demand-pull Leontief");
	await expect(pop).toContainText("not what will happen");
	await expectNoAxeViolations(page);
	await page.keyboard.press("Escape");
	await expect(pop).toHaveCount(0);
	await expect(pill).toBeFocused();
	// focus leaving the pill and its note closes the note
	await pill.press("Enter");
	await expect(pop).toBeVisible();
	await pill.focus();
	await page.keyboard.press("Shift+Tab");
	await expect(pop).toHaveCount(0);
	// a second press on the open pill closes it
	await pill.click();
	await pill.click();
	await expect(pop).toHaveCount(0);
	await pill.click();
	// Safari moves focus to nothing on a mousedown on a button or link, which must not close
	// the note before the click lands; Playwright's WebKit focuses them, so blur stands in
	await page.evaluate(() => document.activeElement.blur());
	await expect(pop).toBeVisible();
	await pop.getByRole("button", { name: "Method and checks" }).click();
	await expect(pop).toHaveCount(0);
	await expect(page.locator("#tab-method")).toHaveAttribute("aria-selected", "true");
	await expect(page.locator("#checks")).toContainText("stored float32 map flows hold producer totals within 1e-6");
	// Details holds no footer of its own; Method keeps the reproduction details
	await expect(page.locator(".pan footer")).toHaveCount(0);
	await expect(page.locator("#provenance-panel")).toBeAttached();
});

test("with reduced motion the replay jumps to the run", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	// the animated replay takes 1.6 s; reduced motion is at the run at once
	await expect(page.getByRole("slider")).toHaveAttribute("aria-valuenow", "100", { timeout: 400 });
});

test("the replay runs a crest along the changing bands, once, and ends on plain fills", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	const slider = page.getByRole("slider");
	await expect(slider).toHaveAttribute("aria-valuenow", "100");
	const crested = page.locator('.bands path[fill^="url(#crest-"]');
	// at rest the bands are plain fills, with no gradients left behind
	await expect(crested).toHaveCount(0);
	await expect(page.locator('linearGradient[id^="crest-"]')).toHaveCount(0);
	await slider.focus();
	await page.keyboard.press("Home");
	await expect(crested).toHaveCount(0);
	await page.keyboard.press("PageUp");
	await page.keyboard.press("PageUp");
	await expect(crested.first()).toBeAttached();
	const n = await crested.count();
	await expect(page.locator('linearGradient[id^="crest-"]')).toHaveCount(n);
	await page.keyboard.press("End");
	await expect(crested).toHaveCount(0);
	// reduced motion: the same frame fades, as before
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.keyboard.press("Home");
	await page.keyboard.press("PageUp");
	await page.keyboard.press("PageUp");
	await expect(slider).toHaveAttribute("aria-valuenow", "50");
	await expect(crested).toHaveCount(0);
});

// The two failure tests use the shipped data: the preview serves it with Range
// support, as GitHub Pages does, so each run is its own request to fail.
test("a run that fails to load says so, and picking it again works", async ({ page }) => {
	await page.goto("");
	await ready(page);
	await page.route("**/*.parquet", (route) => route.abort());
	await page.getByRole("button", { name: "What if…", exact: true }).click();
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: CONSTRUCTION }).click();
	await expect(page.getByText("That run could not be loaded").first()).toBeVisible();
	await expect(page.getByText("Loading the run’s flows…")).toHaveCount(0);
	// read out once, from the map's legend, also while a phone's sheet is closed
	await expect(page.getByRole("status").filter({ hasText: "That run could not be loaded" })).toHaveCount(1);
	await page.unroute("**/*.parquet");
	await page.getByRole("button", { name: "Try again" }).first().click();
	expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
	await expect(page.locator("#headline")).toContainText(CONSTRUCTION);
	await expect(page.getByText("That run could not be loaded")).toHaveCount(0);
	// picking it again from the list works too
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: CONSTRUCTION }).click();
	await expect(page.locator("#headline")).toContainText(CONSTRUCTION);
});

test("a page whose 2011 flows fail to load says so instead of loading for ever", async ({ page }) => {
	let gets = 0;
	// the footer read succeeds, the baseline row group fails
	await page.route("**/*.parquet", (route) =>
		route.request().method() === "GET" && ++gets > 1 ? route.abort() : route.continue(),
	);
	await page.goto("");
	await expect(page.getByRole("alert").filter({ hasText: "could not be loaded" })).toBeVisible();
});

test("a results file the host fails to send asks for a reload, not for a precompute run", async ({ page }) => {
	await page.route("**/data/results.json", (route) => route.fulfill({ status: 503, body: "" }));
	await page.goto("");
	await expect(page.getByRole("alert").filter({ hasText: "The scenario results could not be loaded" })).toBeVisible();
	await expect(page.getByText("No precomputed data here yet")).toHaveCount(0);
});

test("a checkout without results gets a no-data card that leads with the test data", async ({ page }) => {
	await page.route("**/data/results.json", (route) => route.fulfill({ status: 404, body: "" }));
	await page.goto("");
	const card = page.getByRole("region", { name: "No precomputed data here yet" });
	await expect(card.getByRole("heading", { level: 2 })).toHaveText("No precomputed data here yet");
	await expect(card.locator("p").first().getByRole("link")).toHaveAttribute("href", "?data=tests/fixture.json");
	await expect(page.locator("a.skip")).toHaveAttribute("href", "#empty");
	await page.locator("a.skip").focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("#empty")).toBeFocused();
	await expectNoAxeViolations(page);
});

test("map outlines that fail to load say so, and Try again draws the map", async ({ page }) => {
	let fail = true;
	await page.route("**/geo/countries-110m.topo.json", (route) =>
		fail ? route.fulfill({ status: 503, body: "" }) : route.continue(),
	);
	await page.goto(FIXTURE);
	const note = page.getByRole("alert").filter({ hasText: "The map outlines could not be loaded" });
	await expect(note).toBeVisible();
	await expect(page.locator(".mapc .rg")).toHaveCount(0);
	fail = false;
	await note.getByRole("button", { name: "Try again" }).click();
	await ready(page);
	await expect(note).toHaveCount(0);
	await expect(page.locator("#headline")).toBeFocused();
});

test("a run with a failed check is not shown as checks passed", async ({ page }) => {
	await page.route("**/data/results.json", async (route) => {
		const response = await route.fetch();
		const doc = await response.json();
		doc.checks.published_passed_every_check = false;
		await route.fulfill({ response, json: doc });
	});
	await page.goto("");
	await ready(page);
	await expect(page.locator(".pill.ok")).toHaveCount(0);
	await expect(page.locator(".pill.unverified")).toHaveCount(1);
});

test("the rail adds, removes and resets sections", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await openSelection(page);
	const rail = page.getByRole("group", { name: "Industry sections" });
	await rail.getByRole("button", { name: /^Manufacturing/ }).click();
	await rail.getByRole("button", { name: /^Electricity/ }).click();
	await expect(page).toHaveURL(/sections=3,4(&|$)/);
	await expect(page.locator("#headline")).toContainText("through 2 of 15 industry sections");
	await rail.getByRole("button", { name: /^Manufacturing/ }).click();
	await rail.getByRole("button", { name: /^Electricity/ }).click();
	await expect(page).not.toHaveURL(/sections=/);
	await expect(page.locator("#headline")).toContainText("across all 15 industry sections");
});

test("the page fetches nothing but its own files", async ({ page, baseURL }) => {
	const elsewhere = [];
	page.on("request", (r) => {
		if (!r.url().startsWith(baseURL) && !r.url().startsWith("data:")) elsewhere.push(r.url());
	});
	await page.goto(`${FIXTURE}&mode=whatif&scenario=steel-europe-10`);
	await ready(page);
	await expect(page.locator(".kpis.k5 .kpi")).toHaveCount(5);
	expect(elsewhere).toEqual([]);
});

// The shipped data again: each run is its own range request, so A can be slow.
test("a fast run switch ends on the second run, and the slow first one never replaces it", async ({ page }) => {
	await page.goto("");
	await ready(page);
	await page.getByRole("button", { name: "What if…", exact: true }).click();
	await openSelection(page);
	await expect(page.locator(".run.chosen:not(.live-card)")).toContainText(/Chinese coal power/i);
	await expect(page.locator("#headline")).toContainText("would have");
	// every request made between the two clicks is A's: hold them until B is shown
	let hold = false;
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	let held = 0;
	let aStarted;
	const started = new Promise((resolve) => {
		aStarted = resolve;
	});
	const heldRequests = [];
	await page.route("**/*.parquet", async (route) => {
		if (!hold) return route.continue();
		held++;
		heldRequests.push(route.request());
		aStarted();
		await gate;
		await route.continue();
	});
	await page.getByRole("button", { name: "Change the scenario" }).click();
	hold = true;
	await page.getByRole("radio", { name: STEEL_AP }).click();
	await started;
	hold = false;
	// picking a run folds the list: open it again for the second pick
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: CONSTRUCTION }).click();
	const headline = page.locator("#headline");
	await expect(headline).toContainText(CONSTRUCTION);
	expect(held).toBeGreaterThan(0);
	// let all of A's held requests finish, bodies read to the end, and the page settle: B must stay
	release();
	await Promise.all(heldRequests.map(async (request) => (await request.response()).finished()));
	await mapAtRest(page);
	await expect(headline).toContainText(CONSTRUCTION);
	await expect(headline).not.toContainText("Asia-Pacific");
	await expect(page.locator(".run.chosen:not(.live-card)")).toContainText(CONSTRUCTION);
});

test("on a phone the touch targets are 44 px, the rail tabs 36 px and 44 px apart", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	// WebKit's layout rounding can leave a 44 px box at 43.99994 px
	const px = 0.01;
	const heights = async (selector) => {
		const boxes = await page.locator(`${selector}:visible`).evaluateAll((els) =>
			els.map((e) => {
				const r = e.getBoundingClientRect();
				return { name: (e.textContent ?? "").trim().slice(0, 30), h: r.height, cy: r.top + r.height / 2 };
			}),
		);
		expect(boxes.length, selector).toBeGreaterThan(0);
		return boxes;
	};
	const tall = async (selector) => {
		for (const b of await heights(selector)) expect(b.h, `${selector}: ${b.name}`).toBeGreaterThanOrEqual(44 - px);
	};
	for (const s of [".dock .seg button", ".dock .filters", ".sel-chip button", ".mtr .seg button", ".mzm button"])
		await tall(s);
	// the pills and the sentence's controls look smaller; their hit area is 44 px tall
	const reach = await page.locator(".top button.pill:visible, .top a.pill:visible, .hl .tok").evaluateAll((els) =>
		els.map((e) => {
			const r = e.getBoundingClientRect();
			const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
			const at = (dy) => e.contains(document.elementFromPoint(x, y + dy));
			return { name: (e.textContent ?? "").trim().slice(0, 30), ok: at(-21) && at(21) };
		}),
	);
	// #184 merged the two header trust pills into one, so the pills and tokens number two, not three
	expect(reach.length).toBeGreaterThanOrEqual(2);
	for (const r of reach) expect(r.ok, `hit area of ${r.name}`).toBe(true);
	// the author link is 44 px tall; WebKit gives the pill below it the last pixel
	const author = await page.locator(".brand .by a").evaluate((e) => {
		const r = e.getBoundingClientRect();
		const x = r.left + r.width / 2;
		const on = (y) => e.contains(document.elementFromPoint(x, y));
		let [top, bottom] = [r.top + r.height / 2, r.top + r.height / 2];
		while (on(top - 0.25)) top -= 0.25;
		while (on(bottom + 0.25)) bottom += 0.25;
		return bottom - top;
	});
	expect(author, "the author link's hit area").toBeGreaterThanOrEqual(42.5);
	await page.locator(".skip").focus();
	expect((await page.locator(".skip").boundingBox()).height).toBeGreaterThanOrEqual(44);
	await page.locator(".dock .filters").click();
	await expect(page.locator("#side")).toBeVisible();
	// the sheet is visible from the start of its slide-in; measure once it has stopped
	await page.locator("#side").evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
	const rail = await heights("#side .rail .t");
	for (const [i, b] of rail.entries()) {
		expect(b.h, `rail tab ${b.name}`).toBeGreaterThanOrEqual(36 - px);
		if (i > 0) expect(b.cy - rail[i - 1].cy, `centres ${rail[i - 1].name} / ${b.name}`).toBeGreaterThanOrEqual(44 - px);
	}
	for (const s of ["#side .rail .all", "#side .seg button", "#side .run"]) await tall(s);
});

test("axe: the country popover, the globe and the Sankey and Method tabs", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await page.getByRole("button", { name: /^Country:/ }).click();
	await expect(page.getByRole("group", { name: "Choose a country" })).toBeVisible();
	await expectNoAxeViolations(page);
	await page.keyboard.press("Escape");
	await page.goto(`${FIXTURE}&map=globe`);
	await ready(page);
	await expect(page.getByRole("button", { name: "Globe" })).toHaveAttribute("aria-pressed", "true");
	await expectNoAxeViolations(page);
	await page.getByRole("button", { name: /^Details for/ }).click();
	await expect(page.locator("#tab-sankey")).toHaveAttribute("aria-selected", "true");
	await expectNoAxeViolations(page);
	await page.locator("#tab-method").click();
	await expect(page.locator("#tab-method")).toHaveAttribute("aria-selected", "true");
	await expectNoAxeViolations(page);
});

test("“the” goes before the United States wherever its name sits in a phrase", async ({ page }) => {
	await page.goto(`${FIXTURE}&region=US&dir=out`);
	await ready(page);
	await expect(page.locator("#headline")).toContainText("The United States");
	await expect(page.locator(".kpis")).toContainText("outside the United States");
	await expect(page.locator(".lg .lt")).toHaveText("Consumed here, made in the United States");
	await page.getByRole("button", { name: "What if…", exact: true }).filter({ visible: true }).click();
	await expect(page.locator("#headline")).toContainText("released in the United States would have come to");
	await expect(page.locator(".kpis.k5")).toHaveAttribute("aria-label", /^The change in the United States,/);
});

test("the form controls' borders have 3:1 contrast on white and on the soft ground", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	const ratios = await page.evaluate(() => {
		const lum = (rgb) => {
			const c = rgb
				.match(/[\d.]+/g)
				.slice(0, 3)
				.map((v) => Number(v) / 255);
			const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const ratio = (a, b) => {
			const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
			return (hi + 0.05) / (lo + 0.05);
		};
		const probe = document.createElement("i");
		probe.style.color = "var(--soft)";
		document.body.append(probe);
		const soft = getComputedStyle(probe).color;
		probe.remove();
		const border = getComputedStyle(document.querySelector(".cb input")).borderTopColor;
		return { white: ratio(border, "rgb(255, 255, 255)"), soft: ratio(border, soft) };
	});
	expect(ratios.white).toBeGreaterThanOrEqual(3);
	expect(ratios.soft).toBeGreaterThanOrEqual(3);
});

test("on a phone a control's hit area never covers its neighbour", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	// the country and the indicator on neighbouring lines of the sentence
	await page.goto(`${FIXTURE}&region=US&dir=out`);
	await ready(page);
	const stolen = await page
		.locator(".top button.pill:visible, .top a.pill:visible, .brand .by a, .hl .tok")
		.evaluateAll((els) =>
			els.flatMap((e) => {
				const r = e.getBoundingClientRect();
				const points = [0.1, 0.5, 0.9].flatMap((fx) =>
					[r.top + 1, r.bottom - 1].map((y) => [r.left + r.width * fx, y]),
				);
				return points
					.map(([x, y]) => document.elementFromPoint(x, y))
					.filter((hit) => !e.contains(hit))
					.map((hit) => `${e.textContent.trim()} → ${hit?.textContent.trim().slice(0, 30)}`);
			}),
		);
	expect(stolen).toEqual([]);
});

test("on a phone a tap between two lines of the sentence goes to the nearer control", async ({ page, isMobile }) => {
	test.skip(!isMobile, "phone layout only");
	let pairs = 0;
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 800 });
		for (const q of ["&region=US&dir=out", "&region=DE&dir=out", "&region=GB&indicator=3"]) {
			await page.goto(FIXTURE + q);
			await ready(page);
			const found = await page.locator(".hl .tok").evaluateAll((els) => {
				const out = [];
				for (const a of els)
					for (const b of els) {
						const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
						const gap = rb.top - ra.bottom;
						const [l, r] = [Math.max(ra.left, rb.left), Math.min(ra.right, rb.right)];
						if (gap <= 0 || gap > 12 || r - l < 4) continue;
						const x = (l + r) / 2;
						// a quarter of the gap from each line
						const upper = a.contains(document.elementFromPoint(x, ra.bottom + gap / 4));
						const lower = b.contains(document.elementFromPoint(x, rb.top - gap / 4));
						out.push({ pair: `${a.textContent} / ${b.textContent}`, upper, lower });
					}
				return out;
			});
			pairs += found.length;
			for (const f of found) expect(f, `${width} px${q}`).toEqual({ pair: f.pair, upper: true, lower: true });
		}
	}
	expect(pairs, "stacked controls in the sentence").toBeGreaterThan(0);
});

test("the grid's pickers fold with their own Done, named apart from the sheet's", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif`);
	await ready(page);
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: /one product/i }).click();
	await expect(page.locator(".gridpick")).toBeVisible();
	// at most the sheet's own Done answers to the bare name
	expect(await page.getByRole("button", { name: "Done", exact: true }).count()).toBeLessThanOrEqual(1);
	await page.getByRole("button", { name: "Done picking the product, region and cut" }).click();
	await expect(page.locator(".gridpick")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Change the scenario" })).toBeFocused();
});

test("the grid pickers stay open on the grid cell the list also features", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif`);
	await ready(page);
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await page.getByRole("radio", { name: /one product/i }).click();
	const pick = page.locator(".gridpick");
	await pick.getByRole("button", { name: /Asia Pacific/ }).click();
	await pick.getByRole("button", { name: "20%" }).click();
	await expect(pick).toBeVisible();
	await expect(page.getByRole("radio", { name: /one product/i })).toHaveAttribute("aria-checked", "true");
	await pick.getByRole("button", { name: /Africa/ }).click();
	await expect(pick).toBeVisible();
	await expect(page).toHaveURL(/scenario=steel-africa-20/);
});

test("a link to the featured grid cell checks its card, and the grid card opens the pickers", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=steel-asia-pacific-20`);
	await ready(page);
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	const steel = page.getByRole("radio", { name: STEEL_AP });
	await expect(steel).toHaveAttribute("aria-checked", "true");
	await page.getByRole("radio", { name: /one product/i }).click();
	await expect(page.locator(".gridpick")).toBeVisible();
	await expect(steel).toHaveAttribute("aria-checked", "false");
});

test("a run outside the list checks no card, and the arrows move from the focused card", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await expect(page.locator('#run-list [aria-checked="true"]')).toHaveCount(0);
	await expect(page.locator('#run-list [tabindex="0"]')).toHaveCount(1);
	await page.locator('#run-list [tabindex="0"]').focus();
	await page.keyboard.press("ArrowUp");
	await expect(page.locator('#run-list [data-v="grid"]')).toHaveAttribute("aria-checked", "true");
	await expect(page.locator('#run-list [data-v="grid"]')).toBeFocused();
});

test("the grid card leaves a cell that was never computed for the first computed one", async ({ page }) => {
	await page.goto(`${FIXTURE}&mode=whatif`);
	await ready(page);
	await openSelection(page);
	await page.getByRole("button", { name: "Change the scenario" }).click();
	const gridCard = page.getByRole("radio", { name: /one product/i });
	await gridCard.click();
	const pick = page.locator(".gridpick");
	// the fixture has steel in Europe at 10% and 50%, not at 20%
	await pick.getByRole("button", { name: "20%" }).click();
	await expect(pick).toContainText("This combination was not precomputed.");
	await page.getByRole("radio", { name: /Chinese coal power/i }).click();
	await page.getByRole("button", { name: "Change the scenario" }).click();
	await gridCard.click();
	await expect(page).toHaveURL(/scenario=steel-europe-10/);
	await expect(pick.getByRole("button", { name: "10%" })).toHaveAttribute("aria-pressed", "true");
	await expect(pick).not.toContainText("not precomputed");
});

test("the theme toggle switches the theme and the browser keeps the choice", async ({ page, colorScheme }) => {
	await page.goto(FIXTURE);
	await ready(page);
	const root = page.locator("html");
	const first = colorScheme === "dark" ? "dark" : "light";
	const other = first === "dark" ? "light" : "dark";
	await expect(root).toHaveAttribute("data-theme", first);
	const sea = () => page.locator("svg.map path").first().getAttribute("fill");
	const before = await sea();
	// on a phone the toggle sits in the selection sheet
	await openSelection(page);
	await page.getByRole("button", { name: "Dark theme" }).click();
	await expect(root).toHaveAttribute("data-theme", other);
	expect(await sea()).not.toBe(before);
	// the controls fade to their new colours; check contrast once they arrive
	await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
	await expectNoAxeViolations(page);
	await page.reload();
	await ready(page);
	await expect(root).toHaveAttribute("data-theme", other);
	await openSelection(page);
	await expect(page.getByRole("button", { name: "Dark theme" })).toHaveAttribute(
		"aria-pressed",
		String(other === "dark"),
	);
});

test("Escape closes Details while focus is in the sidebar", async ({ page, isMobile }) => {
	test.skip(isMobile, "on a phone Details covers the sidebar");
	await page.goto(FIXTURE);
	await ready(page);
	await page.getByRole("button", { name: /^Details for/ }).click();
	await page.getByRole("button", { name: "Production", exact: true }).click();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toBeHidden();
});

// --- World in the country list ----------------------------------------------------

test("World is the first choice in the country box, in the link and on the map, with no bands", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await openSelection(page);
	const box = page.getByRole("combobox", { name: "Country" });
	await box.focus();
	await expect(page.getByRole("option").first()).toHaveText("World");
	await box.fill("wor");
	await box.press("Enter");
	await expect(page).toHaveURL(/region=world/);
	await expect(page.locator("#headline")).toContainText("The world\u2019s consumption");
	await expect(page.locator(".bands path")).toHaveCount(0);
	await expect(page.locator(".mapc .rg.sel")).toHaveCount(0);
	// nothing on the strip is about a home country
	const strip = page.locator(".main .wstrip");
	await expect(strip.locator(".regions .kpi")).toHaveCount(5);
	await expect(strip).not.toContainText(/Abroad|Largest flow|outside/);
	// the direction picks what the map colours, and the total stays the same
	await expect(page.locator("#headline .n").first()).toHaveText("1,460");
	await page.getByRole("button", { name: "Production", exact: true }).click();
	await expect(page).toHaveURL(/dir=out/);
	await expect(page.locator("#headline")).toContainText("The world released");
	await expect(page.locator("#headline .n").first()).toHaveText("1,460");
	await expectNoAxeViolations(page);
	// the link opens on World again, and the sentence's own list offers it
	await page.reload();
	await ready(page);
	await expect(page.locator("#headline")).toContainText("The world released");
	await page.getByRole("button", { name: /^Country: world/ }).click();
	await expect(page.locator(".pop.country button").first()).toHaveText("World");
	await expect(page.locator(".pop.country button[aria-pressed=true]")).toHaveText("World");
});

test("the World Sankey has five regions on each side, whichever way the map is coloured", async ({ page }) => {
	for (const dir of ["", "&dir=out"]) {
		await page.goto(`${FIXTURE}&region=world&panel=sankey${dir}`);
		await expect(page.locator(".sk .lk").first()).toBeVisible();
		await expect(page.locator('.sk rect[fill="var(--slate)"]')).toHaveCount(10);
		await expect(page.locator(".sk")).not.toContainText(/home|At home/);
		await expect(page.locator(".sk text.h")).toHaveText(["Released in", "Industry", "Consumed in"]);
		await expectNoAxeViolations(page);
	}
});

test("World in What if… splits the run's change by region and leaves the world total to the sentence", async ({
	page,
}) => {
	await page.goto(`${FIXTURE}&region=world&mode=whatif&scenario=cement-in-construction`);
	await ready(page);
	await expect(page.locator("#headline")).toContainText("The world\u2019s consumption would have been linked to");
	await expect(page.locator(".main .kpi.world")).toHaveCount(0);
	await expect(page.locator(".main .wstrip .regions .kpi")).toHaveCount(5);
	await expect(page.locator(".bands path")).toHaveCount(0);
	await expectNoAxeViolations(page);
});

test("on the flat map, zooming with World keeps China in view", async ({ page }) => {
	await page.goto(`${FIXTURE}&region=world&map=flat`);
	await ready(page);
	await page.getByRole("button", { name: "Zoom in" }).click();
	await expect(page.locator("svg.map.zoomed")).toBeVisible();
	await mapAtRest(page);
	const inside = await page.evaluate(() => {
		const c = document.querySelector('.rg[data-region="CN"]').getBoundingClientRect();
		const m = document.querySelector(".mapv").getBoundingClientRect();
		const [x, y] = [(c.left + c.right) / 2, (c.top + c.bottom) / 2];
		return x > m.left && x < m.right && y > m.top && y < m.bottom;
	});
	expect(inside).toBe(true);
});

test("the World tooltip says what a region releases or consumes, with no home or other country", async ({ page }) => {
	const tip = async (q) => {
		await page.goto(`${FIXTURE}&region=world${q}`);
		await ready(page);
		await page.locator('.rg[data-region="CN"]').dispatchEvent("mousemove", { clientX: 300, clientY: 400 });
		return (await page.locator(".tip").textContent()).replace(/\s+/g, " ");
	};
	const flows = await tip("");
	expect(flows).toContain("released here");
	expect(flows).not.toMatch(/for consumption|the world/);
	expect(await tip("&dir=out")).toMatch(/consumed here/);
	const run = await tip("&mode=whatif&scenario=cement-in-construction");
	expect(run).toMatch(/on a 2011 flow of/);
	expect(run).not.toMatch(/for consumption|the world|here/);
});

test("the World Sankey names all five regions on both sides, on every indicator", async ({ page }) => {
	for (const indicator of [5, 3, 7]) {
		await page.goto(`?region=world&indicator=${indicator}&panel=sankey`);
		await expect(page.locator(".sk .lk").first()).toBeVisible();
		for (const name of ["Europe", "Middle East", "America", "Asia Pacific", "Africa"])
			await expect(
				page.locator(".sk text").filter({ hasText: new RegExp(`^${name} `) }),
				`${name} ${indicator}`,
			).toHaveCount(2);
	}
});

test("World's country entry has no code, and its words follow the indicator and direction", async ({ page }) => {
	await page.goto("?region=world&indicator=3&dir=out");
	await ready(page);
	await expect(page.locator(".main .wstrip .regions .gl")).toContainText("where the jobs serve consumption");
	await page.goto(`${FIXTURE}&region=world&panel=method`);
	await expect(page.locator("#tp-method")).toContainText(
		"World totals both (coloured by where emissions are released in Consumption, or where final demand is in Production).",
	);
});

test("clicking a summary card opens the Sankey & table details panel", async ({ page }) => {
	await page.goto(FIXTURE);
	await ready(page);
	await expect(page.locator(".main .direction-cue")).toHaveCount(0);
	await page.locator(".kpis.k3 .kpi-btn").first().click();
	await expect(page.locator("#tab-sankey")).toHaveAttribute("aria-selected", "true");
	await expectNoAxeViolations(page);
});

test("a change reads the same on the strip, the sentence and the map: tiny ones as −<0.01% or in words, the largest cell heaviest", async ({
	page,
}) => {
	for (const q of ["", "&region=world"]) {
		await page.goto(`${FIXTURE}&mode=whatif&scenario=cement-in-construction${q}`);
		await ready(page);
		await expect(page.locator(".kpis.k5 .kpi.lead")).toHaveCount(1);
		// the heaviest cell is the one with the largest change relative to 2011
		const rel = await page
			.locator(".kpis.k5 .kpi")
			.evaluateAll((els) => els.map((e) => [e.classList.contains("lead"), e.querySelector(".ks").textContent]));
		const size = rel.map(([, t]) => {
			const m = t.match(/(<|less than )?([\d.,]+)%/);
			return m ? (m[1] ? 0.005 : Number(m[2].replace(",", ""))) : 0;
		});
		expect(size[rel.findIndex(([lead]) => lead)]).toBe(Math.max(...size));
		// at most one map label is heavier than the rest (the world has none)
		const labels = await page.locator(".lbls text.b").count();
		await expect(page.locator(".lbls text.b.lead")).toHaveCount(labels ? 1 : 0);
		const text = (await page.locator(".wstrip, .hl").allTextContents()).join(" ");
		expect(text).not.toMatch(/<0\.01% (decrease|increase)/);
		// the strip says the change in words, not as a signed figure
		for (const t of rel.map(([, t]) => t))
			expect(t).toMatch(/(lower|higher) than in 2011|no change from 2011|no 2011 flow/);
		if (q === "") {
			await expect(page.locator(".kpi.world .ks")).toHaveText(
				/(lower|higher) than in 2011|no change from 2011|no 2011 total/,
			);
		}
		const weights = await page
			.locator(".kpis.k5 .kpi .kv")
			.evaluateAll((els) =>
				els.map((e) => [e.parentElement.classList.contains("lead"), Number(getComputedStyle(e).fontWeight)]),
			);
		const top = weights.find(([t]) => t)[1];
		for (const [t, w] of weights) if (!t) expect(w).toBeLessThan(top);
	}
});

test("What if… opens folded to the chosen scenario, with the filters above the fold", async ({ page, isMobile }) => {
	test.skip(isMobile, "the sidebar is a sheet on a phone");
	await page.setViewportSize({ width: 1440, height: 900 });
	for (const q of ["&mode=whatif", "&mode=whatif&scenario=steel-asia-pacific-20"]) {
		await page.goto(FIXTURE + q);
		await ready(page);
		await expect(page.locator("#side .run.chosen:not(.live-card)")).toBeVisible();
		await expect(page.locator("#run-list")).toHaveCount(0);
		// Direction and Indicator whole; the industry list (taller than the window) from its first rows
		for (const [name, need] of [
			["Direction", "height"],
			["Indicator", "height"],
			["Industry sections", 150],
		]) {
			const group = page.locator("#side .grp").filter({ has: page.getByText(name, { exact: true }) });
			const b = await group.boundingBox();
			expect(b.y + (need === "height" ? b.height : need), name).toBeLessThanOrEqual(900);
		}
		await page.getByRole("button", { name: "Change the scenario" }).click();
		await expect(page.getByRole("radio").first()).toBeVisible();
	}
});

test("What if… opens folded again after a trip to Flows", async ({ page, isMobile }) => {
	await page.goto(`${FIXTURE}&mode=whatif`);
	await ready(page);
	await openSelection(page);
	const side = page.locator("#side");
	await side.getByRole("button", { name: "Change the scenario" }).click();
	await expect(page.locator("#run-list")).toBeVisible();
	// a phone has the mode buttons in its dock, under the sheet
	if (isMobile) await side.getByRole("button", { name: "Done", exact: true }).click();
	const modes = isMobile ? page.locator(".dock") : side;
	await modes.getByRole("button", { name: /^Flows, / }).click();
	await modes.getByRole("button", { name: "What if…", exact: true }).click();
	await openSelection(page);
	await expect(page.locator("#run-list")).toHaveCount(0);
	await expect(side.getByRole("button", { name: "Change the scenario" })).toBeVisible();
});

test("the preview sends the host's Content-Security-Policy, workers included", async ({ page }) => {
	const res = await page.goto(FIXTURE);
	expect(res.headers()["content-security-policy"]).toContain("worker-src 'self'");
});
