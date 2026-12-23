<script lang="ts">
	import { Badge } from "@/components/ui/badge";

	let {
		title,
		note,
		entries,
	}: {
		title: string;
		note?: string;
		entries: Record<string, string | string[]>;
	} = $props();
</script>

<article class="panel min-w-0 p-4 sm:p-6">
	<header class="mb-4 flex items-center justify-between gap-2">
		<h2 class="title wrap-anywhere">{title}</h2>
		{#if note}<span class="mono-sm shrink-0 text-muted-foreground">{note}</span>{/if}
	</header>
	{#if Object.keys(entries).length}
		<dl class="mono divide-y">
			{#each Object.entries(entries) as [name, value]}
				<div class="flex items-center justify-between gap-4 py-2 wrap-anywhere">
					<dt>{name || "(fallback)"}</dt>
					<dd class="min-w-0 text-right text-muted-foreground">
						{#if note}
							<Badge variant={name === "shopware/core" ? "default" : "secondary"}>
								{Array.isArray(value) ? value.join(", ") : value}
							</Badge>
						{:else}
							{Array.isArray(value) ? value.join(", ") : value}
						{/if}
					</dd>
				</div>
			{/each}
		</dl>
	{:else}
		<p class="text-muted-foreground">None declared.</p>
	{/if}
</article>
