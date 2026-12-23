<script lang="ts">
	import type { Snippet } from "svelte";
	import CopyButton from "./CopyButton.svelte";

	let {
		json,
		title = "composer.json",
		caption = "Copy",
		children,
	}: {
		json: string;
		title?: string;
		caption?: string;
		children?: Snippet;
	} = $props();

	// Keep JSON escaped by Svelte, including quotes and markup from package authors.
	const parts = $derived(json.split(/("(?:[^"\\]|\\.)*")/g));
</script>

<div
	class="min-w-0 overflow-hidden rounded-lg border border-terminal-header bg-terminal text-terminal-foreground"
>
	<div class="flex items-center justify-between gap-2 bg-terminal-header px-4 py-2">
		<span class="mono-sm wrap-anywhere text-terminal-muted">{title}</span>
		<CopyButton text={json} label={`Copy ${title}`} {caption} variant="terminal" />
	</div>
	<pre
		class="mono overflow-x-auto p-4 leading-relaxed max-sm:text-xs max-sm:whitespace-pre-wrap max-sm:wrap-anywhere sm:p-6"><code
			>{#each parts as part, i}{#if i % 2}<span
						class={parts[i + 1].startsWith(":") ? "text-terminal-key" : "text-terminal-string"}
						>{part}</span
					>{:else}{part}{/if}{/each}</code
		></pre>
	{@render children?.()}
</div>
