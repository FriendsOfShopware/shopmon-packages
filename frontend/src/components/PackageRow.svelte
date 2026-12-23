<script lang="ts">
	import { ChevronRightIcon } from "@lucide/svelte";
	import { Badge } from "@/components/ui/badge";
	import type { PublicPackage } from "@/lib/api";
	import { composerRequireCommand, versionCount } from "@/lib/packages";
	import CopyButton from "./CopyButton.svelte";

	let { pkg, isNew }: { pkg: PublicPackage; isNew: boolean } = $props();
</script>

<li class="flex items-center gap-2 px-4 py-4 transition-colors hover:bg-muted sm:gap-4 sm:px-6">
	<a href={`/package/${pkg.name}`} class="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-2">
				<span class="mono font-medium wrap-anywhere">{pkg.name}</span>
				{#if isNew}
					<Badge variant="success" class="font-sans font-bold">New</Badge>
				{/if}
			</div>
			{#if pkg.description}
				<p class="line-clamp-2 wrap-anywhere text-muted-foreground">{pkg.description}</p>
			{/if}
		</div>
		<span class="hidden text-muted-foreground tabular-nums sm:block">{versionCount(pkg)}</span>
		<Badge class="max-w-[40%] shrink-0">{pkg.latestVersion}</Badge>
	</a>
	<CopyButton
		text={composerRequireCommand(pkg.name)}
		label={`Copy composer require for ${pkg.name}`}
	/>
	<a
		href={`/package/${pkg.name}`}
		class="hidden p-1 text-muted-foreground hover:text-primary sm:block"
		aria-label={`View ${pkg.name}`}
		tabindex="-1"
	>
		<ChevronRightIcon class="size-5" />
	</a>
</li>
