// Runs Stryker on the lines this branch changed since its merge base with origin/main and lists
// the mutants that survive. It is the quick check for a pull request: `pnpm mutation` stays the
// full run, because this one never sees survivors in code the branch left alone. The repo keeps no
// survivor list, so every survivor on a changed line is listed, an equivalent mutant too, and the
// script exits 0 whatever survives: the list is for review. Extra arguments go to `stryker run`;
// MUTATION_BASE overrides the base.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import process from "node:process";

const git = (...args) => {
	const run = spawnSync("git", args, { encoding: "utf8", maxBuffer: 268_435_456 });
	if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
	return run.stdout;
};

const base = git("merge-base", "HEAD", process.env.MUTATION_BASE ?? "origin/main").trim();
// -U0 gives one hunk per changed run; the working tree is included, so uncommitted edits count.
const diff = git("diff", "-U0", "--no-renames", "--diff-filter=AM", base, "--", "src");
const config = JSON.parse(readFileSync("stryker.config.json", "utf8"));

const ranges = new Map();
let current = null;
let previous = "";
for (const row of diff.split("\n")) {
	// A file header is `--- a/x` then `+++ b/x`; an added line can also start with `+++ `.
	const header = row.startsWith("+++ ") && previous.startsWith("--- ");
	previous = row;
	if (header) {
		const name = row.slice(6);
		current = config.mutate.some((glob) => matchesGlob(name, glob)) ? name : null;
	}
	const hunk = current && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
	if (!hunk) continue;
	const start = Number(hunk[1]);
	const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
	if (count > 0) ranges.set(current, [...(ranges.get(current) ?? []), `${start}-${start + count - 1}`]);
}

if (ranges.size === 0) {
	console.log(`No mutated source changed since ${base.slice(0, 9)}: nothing to run.`);
	process.exit(0);
}
const mutate = [...ranges].flatMap(([name, spans]) => spans.map((span) => `${name}:${span}`));
console.log(`Mutating ${mutate.length} range(s) in ${ranges.size} file(s) changed since ${base.slice(0, 9)}.`);

// The config's score threshold (break) judges a whole run; a handful of mutants must not trip it,
// and Stryker takes no CLI flag for it, so the run reads a copy of the config without it.
mkdirSync("reports", { recursive: true });
const configFile = "reports/stryker-diff.config.json";
writeFileSync(configFile, JSON.stringify({ ...config, thresholds: { ...config.thresholds, break: null } }));
const run = spawnSync(
	"pnpm",
	["exec", "stryker", "run", configFile, "--mutate", mutate.join(","), ...process.argv.slice(2)],
	{ stdio: "inherit" },
);
if (run.status !== 0) process.exit(run.status ?? 1);

const report = JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8"));
const survivors = Object.entries(report.files).flatMap(([file, { mutants }]) =>
	mutants
		.filter((m) => m.status === "Survived")
		.map(
			(m) => `${file}:${m.location.start.line} ${m.mutatorName} -> ${m.replacement.replaceAll("\n", " ").slice(0, 60)}`,
		),
);
console.log(`${survivors.length} survivor(s) on the changed lines${survivors.length ? ":" : "."}`);
for (const row of survivors) console.log(`+ ${row}`);

if (process.env.GITHUB_STEP_SUMMARY) {
	const lines = [`### ${survivors.length} survivor(s) on the changed lines`, ""];
	for (const row of survivors) lines.push(`- \`${row}\``);
	// The browser-engine tests skip without the 800 MB store, which the job leaves out.
	if (survivors.some((row) => row.startsWith("src/lib/browser-engine/"))) {
		lines.push(
			"",
			"Survivors in `src/lib/browser-engine/` may be false: the tests that kill them need the browser store.",
		);
	}
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
