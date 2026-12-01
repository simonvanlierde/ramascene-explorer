import assert from "node:assert/strict";
import { test } from "node:test";
import { changedRanges } from "../scripts/diff-ranges.js";

const diff = `diff --git a/src/lib/flows.js b/src/lib/flows.js
--- a/src/lib/flows.js
+++ b/src/lib/flows.js
@@ -10,0 +11,2 @@ export function a() {
+++ an added line that looks like a header
+const b = 2;
@@ -20 +22 @@
-old
+new
@@ -30,3 +33,0 @@
-gone
-gone
-gone
diff --git a/src/App.svelte b/src/App.svelte
--- a/src/App.svelte
+++ b/src/App.svelte
@@ -1 +1 @@
-x
+y
--- /dev/null
+++ b/src/lib/range.js
@@ -0,0 +1,4 @@
+new file`;

test("changed ranges: added and changed lines of matching files, not deletions or other files", () => {
	const ranges = changedRanges(diff, ["src/lib/flows.js", "src/lib/range.js"]);
	assert.deepEqual(Object.fromEntries(ranges), {
		"src/lib/flows.js": ["11-12", "22-22"],
		"src/lib/range.js": ["1-4"],
	});
	assert.equal(changedRanges(diff, ["src/lib/*.js"]).size, 2);
	assert.equal(changedRanges("", ["src/**"]).size, 0);
});
