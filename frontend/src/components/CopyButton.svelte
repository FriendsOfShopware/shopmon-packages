<script lang="ts">
	import { CheckIcon, CopyIcon } from "@lucide/svelte";
	import { Button } from "@/components/ui/button";

	let {
		text,
		label,
		variant,
	}: {
		text: string;
		label: string;
		variant?: "ghost" | "outline" | "terminal";
	} = $props();

	let copied = $state(false);
	let resetTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy(event: MouseEvent) {
		event.stopPropagation();
		await navigator.clipboard.writeText(text);
		copied = true;
		clearTimeout(resetTimer);
		resetTimer = setTimeout(() => {
			copied = false;
		}, 1500);
	}
</script>

<Button
	variant={variant === "terminal" ? "ghost" : (variant ?? "ghost")}
	size="icon-sm"
	aria-label={copied ? "Copied" : label}
	class={variant === "terminal"
		? "text-terminal-muted hover:text-terminal-foreground hover:bg-white/10"
		: "text-muted-foreground hover:text-foreground"}
	onclick={copy}
>
	{#if copied}
		<CheckIcon class="text-emerald-500" />
	{:else}
		<CopyIcon />
	{/if}
</Button>
