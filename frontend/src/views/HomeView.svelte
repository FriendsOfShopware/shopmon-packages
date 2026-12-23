<script lang="ts">
	import {
		ArrowRightIcon,
		ExternalLinkIcon,
		HeartIcon,
		RefreshCwIcon,
		TerminalIcon,
		ZapIcon,
	} from "@lucide/svelte";
	import { Badge } from "@/components/ui/badge";
	import { buttonVariants } from "@/components/ui/button";
	import { Skeleton } from "@/components/ui/skeleton";
	import JsonPanel from "@/components/JsonPanel.svelte";
	import ListingStatus from "@/components/ListingStatus.svelte";
	import PackageRow from "@/components/PackageRow.svelte";
	import PackageSearch from "@/components/PackageSearch.svelte";
	import type { PublicPackageListing } from "@/lib/api";
	import { mirrorUrl, shopmonSetupUrl } from "@/lib/mirror";
	import { searchPackages, versionCount } from "@/lib/packages";
	import { getSearchParams, navigate, replaceSearch } from "@/lib/router.svelte";

	let {
		listing,
		error,
		retry,
	}: {
		listing: PublicPackageListing | null;
		error: boolean;
		retry: () => void;
	} = $props();

	const repository = JSON.stringify(
		{ repositories: [{ type: "composer", url: mirrorUrl }] },
		null,
		2,
	);
	const features = [
		{
			icon: ZapIcon,
			title: "Global Cloudflare Edge",
			tag: "CDN",
			description:
				"Cloudflare caches Composer metadata and package archives close to your CI runners, reducing repeat requests to the Shopware store.",
		},
		{
			icon: RefreshCwIcon,
			title: "Hourly Verified Sync",
			tag: "60m",
			description:
				"The mirror checks for new versions every hour and generates file checksums before publishing each package.",
		},
		{
			icon: TerminalIcon,
			title: "Drop-in CI Compatibility",
			tag: "Composer",
			description:
				"Use Composer in GitHub Actions, GitLab CI, or Docker builds. Public packages need no credentials. Set up private packages in Shopmon.",
		},
	];

	const total = $derived(listing?.totalPackages.toLocaleString("en-US"));
	const packages = $derived(listing?.packages ?? []);
	const recent = $derived(
		searchPackages(
			packages.filter((pkg) => pkg.lastMirrorId),
			"",
			"updated",
		).slice(0, 3),
	);
	const newest = $derived(
		new Set(
			searchPackages(
				packages.filter((pkg) => pkg.firstMirrorId),
				"",
				"new",
			)
				.slice(0, 6)
				.map((pkg) => pkg.name),
		),
	);
	const params = $derived(getSearchParams());
	const sort = $derived(params.get("sort") ?? "all");
	const matches = $derived(searchPackages(packages, params.get("q") ?? "", sort));
	const searchUrl = $derived("/search" + (params.size ? "?" + params : ""));

	function setSort(value: string) {
		const next = new URLSearchParams(params);
		if (value === "all") next.delete("sort");
		else next.set("sort", value);
		replaceSearch(next);
	}
</script>

<section class="border-b bg-card">
	<div class="page-width grid items-center gap-8 py-8 sm:py-12 lg:grid-cols-12">
		<div class="flex flex-col gap-4 lg:col-span-7">
			<p class="eyebrow">FriendsOfShopware</p>
			<h1
				class="font-display text-[32px]/[38px] font-bold tracking-[-0.5px] text-balance md:text-[44px]/[52px] md:tracking-[-0.75px]"
			>
				Shopware store packages, mirrored for your CI.
			</h1>
			<p class="lead">
				Shopmon mirrors packages from packages.shopware.com every hour and serves them through
				Cloudflare. Use the Composer snippet for public packages or connect your shop in Shopmon for
				private packages.
			</p>
			<div class="flex flex-wrap items-center gap-4 pt-1">
				<a href={shopmonSetupUrl} class={buttonVariants()}>
					Set up in Shopmon <ExternalLinkIcon class="size-[18px]" />
				</a>
				<a href="/#packages" class={buttonVariants({ variant: "outline" })}>
					Browse {total ?? ""} packages
				</a>
			</div>
			<div
				class="mono-sm flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-muted-foreground tabular-nums"
			>
				{#if listing}
					<span>{total} packages</span>
					<span aria-hidden="true">·</span>
					<span>{listing.totalVersions.toLocaleString("en-US")} versions</span>
					<span aria-hidden="true" class="hidden sm:inline">·</span>
					<span class="hidden sm:inline">Hourly sync</span>
				{:else if !error}
					<Skeleton class="h-4 w-64" />
				{/if}
			</div>
		</div>
		<div class="min-w-0 rounded-lg shadow-lg lg:col-span-5">
			<JsonPanel json={repository}>
				<p
					class="mono-sm border-t border-terminal bg-terminal-header px-4 py-4 leading-relaxed wrap-anywhere text-terminal-muted sm:px-6"
				>
					In <a
						href={shopmonSetupUrl}
						class="text-terminal-key underline underline-offset-2 hover:text-terminal-foreground"
					>
						My Shops
					</a>, edit your shop and add your Shopware store token under Packages Tokens.
				</p>
			</JsonPanel>
		</div>
	</div>
</section>

<section id="why-mirror" class="page-width py-12">
	<h2 class="headline">Why use packages.fos.gg?</h2>
	<p class="mt-1 mb-8 max-w-prose text-muted-foreground">
		Built to keep Shopware CI/CD pipelines fast, deterministic, and resilient against upstream
		outages.
	</p>
	<div class="grid gap-6 md:grid-cols-3">
		{#each features as feature}
			<article class="panel p-6 md:max-lg:p-4">
				<header class="mb-2 flex items-center gap-2">
					<feature.icon class="size-[22px] shrink-0 text-primary" />
					<h3 class="title">{feature.title}</h3>
					<span class="mono-sm ml-auto text-primary md:max-lg:hidden">{feature.tag}</span>
				</header>
				<p class="text-muted-foreground">{feature.description}</p>
			</article>
		{/each}
	</div>
</section>

<section id="packages" aria-label="Package list" class="page-width flex flex-col gap-8 pb-12">
	{#if !listing}
		<ListingStatus {error} {retry} />
	{:else}
		{#if recent.length}
			<div>
				<div class="mb-4 flex items-center justify-between gap-4">
					<h2 class="heading">New &amp; recently mirrored packages</h2>
					<span class="label-sm shrink-0 text-muted-foreground">Updated hourly</span>
				</div>
				<div class="grid gap-4 md:grid-cols-3">
					{#each recent as pkg (pkg.name)}
						<a
							href={`/package/${pkg.name}`}
							class="panel flex flex-col justify-between gap-2 p-4 wrap-anywhere hover:border-primary hover:bg-muted"
						>
							<header class="flex items-start justify-between gap-2">
								<h3 class="mono font-medium">{pkg.name}</h3>
								<Badge class="max-w-[34%] shrink-0">{pkg.latestVersion}</Badge>
							</header>
							{#if pkg.description}
								<p class="line-clamp-2 text-muted-foreground">{pkg.description}</p>
							{/if}
							<div class="mono-sm flex flex-wrap justify-between gap-2 pt-1 text-muted-foreground">
								<span>
									{pkg.shopwareCore ? "shopware/core " + pkg.shopwareCore : versionCount(pkg)}
								</span>
								<span>{pkg.license ?? ""}</span>
							</div>
						</a>
					{/each}
				</div>
			</div>
		{/if}

		<div class="flex flex-col gap-4">
			<form
				class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"
				role="search"
				onsubmit={(event) => {
					event.preventDefault();
					navigate(searchUrl);
				}}
			>
				<PackageSearch total={listing.totalPackages} />
				<div
					class="flex items-center gap-1 self-start rounded-md border bg-secondary p-1 sm:self-auto"
					role="group"
					aria-label="Package order"
				>
					{#each ["All", "New", "Updated"] as label}
						<button
							type="button"
							aria-pressed={sort === label.toLowerCase()}
							onclick={() => setSort(label.toLowerCase())}
							title={label === "New"
								? "Order by first mirrored version"
								: label === "Updated"
									? "Order by last mirrored version"
									: "All packages"}
							class="label-sm rounded-sm px-4 py-1 text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
						>
							{label}
						</button>
					{/each}
				</div>
			</form>
			{#if matches.length}
				<ul class="panel divide-y overflow-hidden">
					{#each matches.slice(0, 6) as pkg (pkg.name)}
						<PackageRow {pkg} isNew={newest.has(pkg.name)} />
					{/each}
				</ul>
			{:else}
				<div class="panel p-8 text-center text-muted-foreground" role="status">
					{listing.totalPackages
						? "No mirrored packages match your search."
						: "No packages have been mirrored yet."}
				</div>
			{/if}
			<a
				href={searchUrl}
				class="label inline-flex items-center gap-2 self-center text-primary hover:underline"
			>
				{params.has("q") ? `View results (${matches.length})` : "View all packages"} and filters
				<ArrowRightIcon class="size-4" />
			</a>
		</div>
	{/if}
</section>

<section id="sponsors" class="border-t bg-muted">
	<div class="page-width py-12">
		<article
			class="panel flex flex-col items-start justify-between gap-6 p-6 md:flex-row md:items-center md:p-8"
		>
			<div class="max-w-prose">
				<p class="eyebrow">Open source infrastructure</p>
				<h2 class="heading mt-1">Keep packages.fos.gg fast for the Shopware community</h2>
				<p class="mt-2 text-muted-foreground">
					Maintained by FriendsOfShopware. Sponsorships help cover bandwidth, compute, and hourly
					mirroring for {total ?? ""} store packages.
				</p>
				<div class="mt-3 flex flex-wrap gap-2">
					{#each ["Cloudflare OSS", "FriendsOfShopware", "Agency Partners"] as sponsor}
						<Badge variant="secondary" class="font-sans font-bold">{sponsor}</Badge>
					{/each}
				</div>
			</div>
			<a href="https://github.com/sponsors/shyim" class={buttonVariants()}>
				<HeartIcon class="size-[18px]" /> Sponsor on GitHub
			</a>
		</article>
	</div>
</section>
