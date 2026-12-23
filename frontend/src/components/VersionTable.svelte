<script lang="ts">
	import { Badge } from "@/components/ui/badge";
	import type { PackageVersion } from "@/lib/api";
	import { releaseDate } from "@/lib/packages";

	let { versions }: { versions: PackageVersion[] } = $props();
</script>

<div class="panel overflow-x-auto">
	<table class="w-full text-left">
		<thead
			class="label-sm border-b bg-muted tracking-wider text-muted-foreground uppercase max-sm:sr-only"
		>
			<tr>
				<th scope="col">Version</th>
				<th scope="col">PHP</th>
				<th scope="col">Shopware core</th>
				<th scope="col">Dist</th>
				<th scope="col" class="text-right">Released</th>
			</tr>
		</thead>
		<tbody class="mono divide-y text-muted-foreground tabular-nums">
			{#each versions as version, i (version.version)}
				<tr class="transition-colors hover:bg-muted">
					<td class="text-foreground">
						<div class="flex items-center gap-2">
							{version.version}
							{#if i === 0}<Badge variant="success" class="font-sans font-bold">latest</Badge>{/if}
						</div>
					</td>
					<td><span class="mr-1 sm:hidden">PHP</span>{version.php ?? "—"}</td>
					<td><span class="mr-1 sm:hidden">Shopware core</span>{version.shopwareCore ?? "—"}</td>
					<td class="mono-sm">
						zip{version.distReference ? " · " + version.distReference.slice(0, 7) : ""}
					</td>
					<td class="text-right">{releaseDate(version.releasedAt)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	th,
	td {
		padding-inline: clamp(0.75rem, 1.6vw, 1.5rem);
		white-space: nowrap;
	}
	th {
		padding-block: 0.5rem;
	}
	td {
		padding-block: 1rem;
	}

	@media (width < 40rem) {
		table,
		tbody {
			display: block;
		}
		tr {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 0.5rem 0.75rem;
			padding: 1rem;
		}
		td {
			padding: 0;
			font-size: 0.75rem;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		td:first-child {
			flex: 1 1 calc(100% - 6.25rem);
			order: -2;
		}
		td:last-child {
			order: -1;
		}
	}
</style>
