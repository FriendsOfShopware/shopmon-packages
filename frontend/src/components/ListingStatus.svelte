<script lang="ts">
	import { Button } from "@/components/ui/button";
	import { Skeleton } from "@/components/ui/skeleton";

	let { error, retry }: { error: boolean; retry: () => void } = $props();
</script>

{#if error}
	<div class="panel px-6 py-12 text-center" role="alert">
		<p class="text-muted-foreground">The package list could not be loaded.</p>
		<Button variant="outline" size="sm" class="mt-4" onclick={retry}>Try again</Button>
	</div>
{:else}
	<div class="panel divide-y" aria-label="Loading packages" role="status">
		{#each Array(6) as _}
			<div class="p-4">
				<Skeleton class="h-4 w-1/3" />
				<Skeleton class="mt-2 h-3 w-2/3" />
			</div>
		{/each}
	</div>
{/if}
