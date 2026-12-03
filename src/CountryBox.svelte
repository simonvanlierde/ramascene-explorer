<script>
// The country combobox (WAI-ARIA combobox with a listbox popup): type to
// filter by name or code, arrows to move, Enter to choose, Escape to close.
import { tick } from "svelte";
import { countrySearch } from "./lib/country-search.js";
import { placeName, WORLD } from "./lib/flows.js";
import { msg } from "./lib/messages.js";
import { ui } from "./view.svelte.js";

let { meta, labelledby } = $props();
const nm = (i) => placeName(meta, i);

// meta never changes: the page mounts once per load
// svelte-ignore state_referenced_locally
const search = countrySearch(meta);
// svelte-ignore state_referenced_locally
let text = $state(nm(ui.who));
let open = $state(false);
let active = $state(0);
let input = $state();
let list = $state();
let focused = false;

let typing = $state(false);
const options = $derived(search(typing ? text : ""));
const empty = $derived(open && options.length === 0);

// follow selections made elsewhere (map, sentence) while not typing
$effect(() => {
	const name = nm(ui.who);
	if (!focused) text = name;
});

async function revealActive() {
	await tick();
	const option = list?.querySelector(`[data-i="${options[active]}"]`);
	if (!open || !option) return;
	const top = option.offsetTop;
	const bottom = top + option.offsetHeight;
	if (top < list.scrollTop) list.scrollTop = top;
	else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}
function show() {
	typing = false;
	open = true;
	active = Math.max(0, search("").indexOf(ui.who));
	void revealActive();
}
function reset() {
	typing = false;
	text = nm(ui.who);
	open = false;
}
function choose(i) {
	ui.who = i;
	reset();
}
async function selectRestoredText() {
	await tick();
	if (!open && input === document.activeElement) input.select();
}
function keys(e) {
	if (e.isComposing) return;
	if (e.key === "ArrowDown" || e.key === "ArrowUp") {
		e.preventDefault();
		if (!open) return show();
		const n = Math.max(1, options.length);
		active = (active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
		void revealActive();
	} else if (e.key === "Enter" && open) {
		e.preventDefault();
		if (options[active] != null) {
			choose(options[active]);
			void selectRestoredText();
		}
	} else if (e.key === "Escape" && open) {
		e.preventDefault();
		e.stopPropagation();
		reset();
		void selectRestoredText();
	}
}
</script>

<div class="cb">
	<svg class="mag" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
	<input
		bind:this={input}
		type="text"
		role="combobox"
		aria-labelledby={labelledby}
		aria-autocomplete="list"
		aria-expanded={open}
		aria-controls="country-list"
		aria-activedescendant={open && options[active] != null ? `country-${options[active]}` : undefined}
		autocomplete="off"
		spellcheck="false"
		bind:value={text}
		onfocus={() => {
			focused = true;
			input.select();
			show();
		}}
		onclick={() => {
			if (!open) show();
		}}
		oninput={() => {
			typing = true;
			open = true;
			active = 0;
			void revealActive();
		}}
		onkeydown={keys}
		onblur={() => {
			focused = false;
			reset();
		}}
	/>
	<ul id="country-list" role="listbox" tabindex="-1" aria-label={msg.countryBox.list} bind:this={list} hidden={!open}>
		{#each options as i, j (i)}
			<!-- svelte-ignore a11y_click_events_have_key_events: the input owns the keyboard -->
			<li
				id="country-{i}"
				role="option"
				data-i={i}
				aria-selected={j === active}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => {
					choose(i);
					input.blur();
				}}
			>
				{nm(i)}{#if i !== WORLD}<span>{meta.country_codes[i]}</span>{/if}
			</li>
		{:else}
			<li class="none" role="option" aria-selected="false" aria-disabled="true">{msg.countryBox.none}</li>
		{/each}
	</ul>
	<p class="sr-only" role="status">{empty ? msg.countryBox.none : ""}</p>
</div>
