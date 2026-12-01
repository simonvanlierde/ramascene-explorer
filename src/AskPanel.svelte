<script>
// Ask: a question to a model the reader runs (?ask=), answered as a view change or a custom
// scenario. The model only picks catalogue names; the page's engine computes, through the
// custom form's own worker. Everything the model sends is rendered as text, never markup.
import { applyView, ask, askSchema, leverText, systemPrompt, toModelDetails } from "./lib/ask.js";
import { capitalise } from "./lib/flows.js";
import { msg } from "./lib/messages.js";
import { ui } from "./view.svelte.js";

// base: the model server's base URL; model: its name, or null for the first one it lists;
// panel: the mounted LivePanel (its catalogue(), runScenario() and cancelRun()); meta: the page's data
let { base, model = null, panel, meta } = $props();
let question = $state("");
let busy = $state(false);
let error = $state("");
// the error is a failed run's, which the page's own live region already announced
let quiet = $state(false);
// the last answer: {reply, levers (the names the model chose), outcome}
let answer = $state.raw(null);
// set while busy: Cancel aborts the model call through it
let stop = null;
// true while Ask's own scenario runs: Cancel stops only that run, never one the Custom form started
let ownRun = false;
// a run the Custom form starts itself replaces what the map shows, so the last answer no longer
// holds; busy is tracked too, for an answer that lands while such a run computes. Ask's own runs
// end (running false) before busy does, so they keep theirs.
$effect(() => {
	if (panel.isRunning() && !busy) {
		answer = null;
		error = "";
	}
});

// Errors about the model's answer say what to do next; the same messages serve the WebMCP tools.
function rephrase(fn) {
	try {
		return fn();
	} catch (e) {
		e.message += msg.ask.rephrase;
		throw e;
	}
}

async function submit(event) {
	event.preventDefault();
	const q = question.trim();
	if (!q || busy) return;
	busy = true;
	error = "";
	quiet = false;
	answer = null;
	stop = new AbortController();
	try {
		// Cancel must not wait for a slow data load to end
		const { signal } = stop;
		const aborted = new Promise((_, reject) =>
			signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true }),
		);
		const catalog = await Promise.race([panel.catalogue(), aborted]);
		if (!catalog) throw new Error(msg.ask.noData);
		const got = await ask({ base, model, system: systemPrompt(catalog), schema: askSchema(catalog), question: q, cancel: stop.signal });
		const reply = typeof got.reply === "string" ? got.reply : "";
		if (got.action === "view") {
			answer = { reply, levers: [], outcome: meta ? rephrase(() => applyView(got, meta, ui)) : applyView(got, meta, ui) };
		} else if (got.action === "whatif") {
			const scenario = { label: "custom scenario", model_details: rephrase(() => toModelDetails(got.levers, catalog)) };
			ownRun = true;
			const { ok, text, cancelled } = await panel.runScenario(scenario).finally(() => {
				ownRun = false;
			});
			if (cancelled) answer = { reply: "", levers: [], outcome: msg.cancelled };
			else if (!ok) {
				quiet = true;
				throw new Error(text);
			} else answer = { reply, levers: got.levers.map(leverText), outcome: text, ran: true };
		} else if (got.action === "none") {
			answer = { reply, levers: [], outcome: msg.ask.nothing };
		} else throw new Error(msg.ask.noAction);
	} catch (e) {
		if (e.name === "AbortError") answer = { reply: "", levers: [], outcome: msg.cancelled };
		else {
			const m = capitalise(e.message);
			error = /[.!?]$/.test(m) ? m : `${m}.`;
		}
	} finally {
		busy = false;
		stop = null;
	}
}

function cancel() {
	stop?.abort();
	if (ownRun) panel.cancelRun();
	document.getElementById("ask-q")?.focus();
}
</script>

<section id="ask" aria-labelledby="ask-title">
	<div class="run chosen live-card">
		<span><b id="ask-title">{msg.ask.title}</b><small>{msg.ask.who(base)}</small></span>
	</div>
	<form id="ask-form" onsubmit={submit} aria-busy={busy}>
		<label for="ask-q">{msg.ask.question}</label>
		<input id="ask-q" type="text" bind:value={question} required aria-describedby="ask-q-h" />
		<small class="fh" id="ask-q-h">{msg.ask.example}</small>
		<button type="submit" class="go" id="ask-go" aria-disabled={busy}>{busy ? msg.ask.asking : msg.ask.ask}</button>
		{#if busy}<button type="button" class="chipb" id="ask-cancel" onclick={cancel}>{msg.cancel}</button>{/if}
	</form>
	<div role="status" id="ask-answer">
		{#if busy}
			<p class="hint">{msg.ask.busy}</p>
		{:else if answer}
			<!-- the model server's words, not this page's: labelled so a crafted ?ask= cannot pass for the site -->
			{#if answer.reply}<p class="hint" id="ask-reply">{msg.ask.says(answer.reply)}</p>{/if}
			{#if answer.levers.length}
				<p class="hint">{msg.ask.chose}</p>
				<ul class="hint" id="ask-levers">
					{#each answer.levers as l}<li>{l}</li>{/each}
				</ul>
			{/if}
			{#if answer.outcome && !answer.ran}<p class="hint" id="ask-outcome">{answer.outcome}</p>{/if}
		{/if}
	</div>
	<!-- a run's outcome: the page's own live region has already read it out -->
	{#if !busy && answer?.ran}<p class="hint" id="ask-outcome">{answer.outcome}</p>{/if}
	<p class="hint bad" id="ask-error" role={quiet ? null : "alert"}>{error}</p>
</section>
