import { matchesGlob } from "node:path";

// The added or changed line ranges per file in a `git diff -U0`, for the files matching one of
// the globs: Map of path to ["start-end", ...]. A hunk that only deletes lines adds none.
export function changedRanges(diff, globs) {
	const ranges = new Map();
	let current = null;
	let previous = "";
	for (const row of diff.split("\n")) {
		// A file header is `--- a/x` then `+++ b/x`; an added line can also start with `+++ `.
		const header = row.startsWith("+++ ") && previous.startsWith("--- ");
		previous = row;
		if (header) {
			const name = row.slice(6);
			current = globs.some((glob) => matchesGlob(name, glob)) ? name : null;
		}
		const hunk = current && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
		if (!hunk) continue;
		const start = Number(hunk[1]);
		const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
		if (count > 0) ranges.set(current, [...(ranges.get(current) ?? []), `${start}-${start + count - 1}`]);
	}
	return ranges;
}
