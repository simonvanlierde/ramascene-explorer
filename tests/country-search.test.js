import assert from "node:assert/strict";
import { test } from "node:test";
import { countrySearch } from "../src/lib/country-search.js";
import { WORLD } from "../src/lib/flows.js";

const meta = {
	countries: [
		"Switzerland",
		"China",
		"Czech Republic",
		"United States",
		"United Kingdom",
		"Turkey",
		"RoW Asia and Pacific",
	],
	country_codes: ["CH", "CN", "CZ", "US", "GB", "TR", "WA"],
};
const search = countrySearch(meta);

test("country search keeps World first and sorts an unfiltered list by displayed name", () => {
	assert.deepEqual(search(""), [WORLD, 1, 2, 6, 0, 5, 4, 3]);
	assert.deepEqual(search("WORLD"), [WORLD]);
});

test("codes, aliases, accents and punctuation resolve without changing the displayed name or link code", () => {
	assert.deepEqual(search(" ch "), [0, 1, 2]);
	assert.deepEqual(search("U.K."), [4]);
	assert.deepEqual(search("USA"), [3]);
	assert.deepEqual(search("Czechia"), [2]);
	assert.deepEqual(search("TURKIYE"), [5]);
	assert.deepEqual(search("rest of asia pacific"), [6]);
	assert.deepEqual(search("wa"), [6]);
	assert.deepEqual(search("röw asia"), [6]);
});

test("prefixes come before interior fragments, and unknown regions do not become guesses", () => {
	assert.deepEqual(search("swi"), [0]);
	assert.equal(search("united")[0], 4);
	assert.deepEqual(search("Atlantis"), []);
	assert.deepEqual(search("!"), []);
});
