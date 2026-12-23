<script lang="ts">
	import { onDestroy } from "svelte";
	import { CheckIcon, CopyIcon, XIcon } from "@lucide/svelte";
	import { Button } from "@/components/ui/button";

	let {
		text,
		label,
		caption,
		variant = "ghost",
	}: {
		text: string;
		label: string;
		caption?: string;
		variant?: "ghost" | "outline" | "terminal";
	} = $props();

	let feedback = $state("");
	let resetTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(resetTimer));

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			feedback = "Copied";
		} catch {
			feedback = "Copy failed";
		}
		clearTimeout(resetTimer);
		resetTimer = setTimeout(() => (feedback = ""), 1500);
	}
</script>

<Button
	variant={variant === "terminal" ? "ghost" : variant}
	size={caption ? "sm" : "icon-sm"}
	aria-label={feedback || label}
	title={feedback || label}
	class={variant === "terminal"
		? "h-auto gap-1 rounded-sm py-1 text-xs text-terminal-muted hover:bg-white/10 hover:text-terminal-foreground focus-visible:ring-white"
		: "h-auto gap-1 rounded-sm py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"}
	onclick={copy}
>
	{#if feedback === "Copied"}
		<CheckIcon />
	{:else if feedback}
		<XIcon />
	{:else}
		<CopyIcon class={caption ? "size-4" : "size-[18px]"} />
	{/if}
	{#if caption}{feedback || caption}{/if}
</Button>
