import { placeName, WORLD } from "./flows.js";
import { LOCALE, msg } from "./messages.js";

const compareNames = new Intl.Collator(LOCALE, { sensitivity: "base" }).compare;

function fold(value) {
	return value
		.toLocaleLowerCase(LOCALE)
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

export function countrySearch(meta) {
	const entries = [
		{ i: WORLD, label: placeName(meta, WORLD), code: "", names: [fold(msg.world)], aliases: [] },
		...meta.countries
			.map((name, i) => {
				const code = meta.country_codes[i];
				const label = placeName(meta, i);
				return {
					i,
					label,
					code: fold(code),
					names: [fold(label), fold(name)],
					aliases: (msg.placeAliases[code] ?? []).map(fold),
				};
			})
			.sort((a, b) => compareNames(a.label, b.label) || a.i - b.i),
	];
	const all = entries.map(({ i }) => i);
	return (text) => {
		if (!text.trim()) return all;
		const q = fold(text);
		if (!q) return [];
		const compact = q.replaceAll(" ", "");
		const matches = [];
		for (const { i, code, names, aliases } of entries) {
			if (compact === code) matches.push({ i, rank: 0 });
			else if (names.includes(q) || aliases.includes(q) || (compact.length <= 3 && aliases.includes(compact))) {
				matches.push({ i, rank: 1 });
			} else if (names.some((name) => name.startsWith(q))) matches.push({ i, rank: 2 });
			else if (names.some((name) => name.includes(q))) matches.push({ i, rank: 3 });
		}
		return matches.sort((a, b) => a.rank - b.rank).map(({ i }) => i);
	};
}
