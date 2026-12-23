<script lang="ts">
	import { MediaQuery } from "svelte/reactivity";
	import { ChevronDownIcon, XIcon } from "@lucide/svelte";
	import CopyButton from "@/components/CopyButton.svelte";
	import ListingStatus from "@/components/ListingStatus.svelte";
	import PackageSearch from "@/components/PackageSearch.svelte";
	import { Badge } from "@/components/ui/badge";
	import type { PublicPackageListing } from "@/lib/api";
	import {
		composerRequireCommand,
		filterPackages,
		releaseDate,
		searchPackages,
		versionCount,
		type Facet,
	} from "@/lib/packages";
	import { getSearchParams, replaceSearch } from "@/lib/router.svelte";

	let {
		listing,
		error,
		retry,
	}: {
		listing: PublicPackageListing | null;
		error: boolean;
		retry: () => void;
	} = $props();

	const wide = new MediaQuery("(min-width: 64rem)");
	const pageSize = 6;
	const params = $derived(getSearchParams());
	const query = $derived(params.get("q")?.trim() ?? "");
	const sort = $derived(params.get("sort") ?? "relevance");
	const matches = $derived(searchPackages(listing?.packages ?? [], query, sort));

	const filtered = $derived(filterPackages(matches, params));
	const filters = $derived(filtered.filters);
	const results = $derived(filtered.results);
	const active = $derived(
		filters.flatMap((group) =>
			group.selected.map((value) => ({ key: group.key, value, label: group.prefix + value })),
		),
	);

	const pages = $derived(Math.max(1, Math.ceil(results.length / pageSize)));
	const page = $derived(Math.min(pages, Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1)));
	const visible = $derived(results.slice((page - 1) * pageSize, page * pageSize));
	const firstPage = $derived(Math.max(1, Math.min(page - 1, pages - 2)));

	const pageNumbers = $derived(Array.from({ length: Math.min(3, pages) }, (_, i) => firstPage + i));

	function update(key: Facet | "sort", value: string) {
		const next = new URLSearchParams(params);
		next.delete("page");
		if (key === "sort") {
			if (value === "relevance") next.delete(key);
			else next.set(key, value);
		} else if (next.getAll(key).includes(value)) {
			next.delete(key, value);
		} else {
			next.append(key, value);
		}
		replaceSearch(next);
	}

	function reset() {
		const next = new URLSearchParams(params);
		for (const { key } of filters) next.delete(key);
		next.delete("page");
		replaceSearch(next);
	}

	function pageUrl(number: number) {
		const next = new URLSearchParams(params);
		next.set("page", String(number));
		return "/search?" + next;
	}
</script>

<div class="page-width flex flex-col gap-8 py-8">
	<section class="flex flex-col gap-4">
		<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
			<div class="min-w-0">
				<h1 class="headline">Search Packages</h1>
				{#if listing}
					<p class="wrap-anywhere text-muted-foreground tabular-nums" role="status">
						Showing {visible.length} of {results.length} packages{query
							? ` matching “${query}”`
							: ""}
					</p>
				{/if}
			</div>
			<div class="flex shrink-0 items-center gap-2">
				<label for="sort" class="label-sm text-muted-foreground">Sort by</label>
				<select
					id="sort"
					value={sort}
					onchange={(event) => update("sort", event.currentTarget.value)}
					class="rounded-md border bg-card px-3 py-1"
				>
					<option value="relevance">Relevance</option>
					<option value="updated">Recently synced</option>
					<option value="versions">Most versions</option>
					<option value="new">Newest packages</option>
				</select>
			</div>
		</div>
		<PackageSearch />
		{#if active.length}
			<div class="label-sm flex flex-wrap items-center gap-2">
				<span class="text-muted-foreground">Active filters</span>
				{#each active as item}
					<button
						class="mono-sm inline-flex items-center gap-1 rounded-sm bg-accent px-2 py-1 wrap-anywhere text-accent-foreground"
						aria-label={`Remove ${item.label}`}
						onclick={() => update(item.key, item.value)}
					>
						{item.label}
						<XIcon class="size-3 shrink-0" />
					</button>
				{/each}
				<button class="px-1 text-primary hover:underline" onclick={reset}>Reset filters</button>
			</div>
		{/if}
	</section>

	{#if !listing}
		<ListingStatus {error} {retry} />
	{:else}
		<div class="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
			<aside aria-label="Package filters" class="panel relative min-w-0 p-4 lg:col-span-3 lg:p-6">
				<details open={wide.current} class="group">
					<summary class="title flex w-fit cursor-pointer list-none items-center gap-2">
						Filters <ChevronDownIcon class="size-4 group-open:rotate-180" />
					</summary>
					{#each filters as group (group.key)}
						{#if group.options.length}
							<fieldset class="mt-6 min-w-0 border-t pt-4">
								<legend class="label-sm pr-2 tracking-wider text-muted-foreground uppercase">
									{group.label}
								</legend>
								<div class="flex max-h-48 flex-col gap-2 overflow-y-auto p-1">
									{#each group.options as [value, count] (value)}
										<label class="mono-sm flex cursor-pointer items-center gap-2">
											<input
												type="checkbox"
												name={group.key}
												{value}
												checked={group.selected.includes(value)}
												onchange={() => update(group.key, value)}
												class="size-4 shrink-0 cursor-pointer accent-primary"
											/>
											<span class="wrap-anywhere">{value}</span>
											<span class="ml-auto text-muted-foreground tabular-nums">{count}</span>
										</label>
									{/each}
								</div>
							</fieldset>
						{/if}
					{/each}
					{#if !filters.some((group) => group.options.length)}
						<p class="mt-4 text-muted-foreground">No filters available.</p>
					{/if}
				</details>
				<button
					class="label-sm absolute top-5 right-4 text-primary hover:underline disabled:text-muted-foreground lg:top-7 lg:right-6"
					disabled={!active.length}
					onclick={reset}
				>
					Clear
				</button>
			</aside>

			<section aria-label="Search results" class="flex min-w-0 flex-col gap-4 lg:col-span-9">
				{#each visible as pkg (pkg.name)}
					<article class="panel flex flex-col gap-2 p-4 wrap-anywhere hover:border-primary sm:p-6">
						<div class="flex flex-wrap items-start justify-between gap-4">
							<div class="min-w-0 flex-1 basis-64">
								<div class="flex flex-wrap items-center gap-2">
									<h2 class="font-mono text-[15px]/[22px] font-medium tracking-[-0.2px]">
										<a href={`/package/${pkg.name}`} class="hover:text-primary">{pkg.name}</a>
									</h2>
									<Badge>{pkg.latestVersion}</Badge>
								</div>
								{#if pkg.description}
									<p class="mt-1 text-muted-foreground">{pkg.description}</p>
								{/if}
							</div>
							<CopyButton
								variant="outline"
								caption="Copy require"
								label={`Copy composer require for ${pkg.name}`}
								text={composerRequireCommand(pkg.name)}
							/>
						</div>
						<div class="mono-sm flex flex-wrap items-center gap-2 pt-1 text-muted-foreground">
							{#if pkg.shopwareCore}<Badge variant="secondary">
									shopware/core {pkg.shopwareCore}
								</Badge>{/if}
							{#if pkg.php}<Badge variant="secondary">php {pkg.php}</Badge>{/if}
							{#if pkg.license}
								<Badge variant={pkg.license === "proprietary" ? "secondary" : "success"}>
									{pkg.license}
								</Badge>
							{/if}
							<span class="ml-auto">
								{versionCount(pkg)}{pkg.releasedAt ? " · " + releaseDate(pkg.releasedAt) : ""}
							</span>
						</div>
					</article>
				{:else}
					<div class="panel p-8 text-center text-muted-foreground">
						<p>No packages match your active query and filters.</p>
						<a class="label mt-3 inline-block text-primary hover:underline" href="/search">
							Show all packages
						</a>
					</div>
				{/each}

				{#if pages > 1}
					<nav
						aria-label="Search results pagination"
						class="flex flex-wrap items-center justify-between gap-2 pt-2"
					>
						<span class="text-muted-foreground tabular-nums">Page {page} of {pages}</span>
						<div class="label-sm flex items-center gap-1">
							{#if page > 1}
								<a
									class="rounded-sm border bg-card px-4 py-1 hover:bg-muted"
									href={pageUrl(page - 1)}
								>
									Previous
								</a>
							{:else}
								<button class="rounded-sm border px-4 py-1 opacity-50" disabled>Previous</button>
							{/if}
							{#each pageNumbers as number}
								<a
									class="mono-sm rounded-sm border bg-card px-2 py-1 hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
									aria-current={page === number ? "page" : undefined}
									href={pageUrl(number)}
								>
									{number}
								</a>
							{/each}
							{#if page < pages}
								<a
									class="rounded-sm border bg-card px-4 py-1 hover:bg-muted"
									href={pageUrl(page + 1)}
								>
									Next
								</a>
							{:else}
								<button class="rounded-sm border px-4 py-1 opacity-50" disabled>Next</button>
							{/if}
						</div>
					</nav>
				{/if}
			</section>
		</div>
	{/if}
</div>
