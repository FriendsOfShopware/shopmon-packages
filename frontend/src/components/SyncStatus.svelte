<script lang="ts">
	import { onMount } from "svelte";

	let { timestamp }: { timestamp: number } = $props();
	let now = $state(Date.now());

	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});

	const minutes = $derived(Math.floor((now - timestamp * 1000) / 60_000));
	const ago = $derived.by(() => {
		if (minutes < 1) return "just now";
		if (minutes < 60) return `${minutes} min ago`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
		const days = Math.floor(hours / 24);
		return days === 1 ? "1 day ago" : `${days} days ago`;
	});
</script>

<time
	datetime={new Date(timestamp * 1000).toISOString()}
	class="label-sm hidden items-center gap-1 rounded-sm px-2 py-1 tabular-nums sm:inline-flex {minutes <
	120
		? 'bg-success-container text-success-foreground'
		: 'bg-secondary text-muted-foreground'}"
>
	<span class="size-2 rounded-full {minutes < 120 ? 'bg-success' : 'bg-current'}"></span>
	Synced {ago}
</time>
