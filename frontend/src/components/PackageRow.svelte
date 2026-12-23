<script lang="ts">
	import { ChevronRightIcon } from "@lucide/svelte";
	import { Badge } from "@/components/ui/badge";
	import type { PublicPackage } from "@/lib/api";
	import CopyButton from "./CopyButton.svelte";

	let { pkg }: { pkg: PublicPackage } = $props();

	const vendor = $derived(pkg.name.split("/")[0]);
	const shortName = $derived(pkg.name.split("/").slice(1).join("/"));
</script>

<li class="border-b border-border last:border-b-0">
	<div class="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40 sm:gap-4">
		<a
			href={`/package/${pkg.name}`}
			class="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:gap-4"
		>
			<span class="min-w-0 flex-1">
				<span class="block truncate font-mono text-sm">
					<span class="text-muted-foreground">{vendor}/</span><span class="font-medium text-foreground"
						>{shortName}</span
					>
				</span>
				{#if pkg.description}
					<span class="mt-0.5 block truncate text-sm text-muted-foreground">
						{pkg.description}
					</span>
				{/if}
			</span>
			<span class="hidden shrink-0 text-xs text-muted-foreground sm:block">
				{pkg.versions.length}
				{pkg.versions.length === 1 ? "version" : "versions"}
			</span>
			<Badge variant="secondary" class="shrink-0 bg-accent font-mono text-accent-foreground">
				{pkg.latestVersion}
			</Badge>
		</a>
		<CopyButton
			text={`composer require ${pkg.name}`}
			label={`Copy composer require for ${pkg.name}`}
		/>
		<a
			href={`/package/${pkg.name}`}
			class="text-muted-foreground transition-colors hover:text-foreground"
			aria-label={`View ${pkg.name}`}
			tabindex="-1"
		>
			<ChevronRightIcon class="size-4" />
		</a>
	</div>
</li>
