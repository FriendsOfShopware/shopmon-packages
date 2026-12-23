<script lang="ts">
	import { tick } from "svelte";
	import { ExternalLinkIcon } from "@lucide/svelte";
	import SyncStatus from "@/components/SyncStatus.svelte";
	import { fetchPackages, type PublicPackageListing } from "@/lib/api";
	import { getCurrentPath } from "@/lib/router.svelte";
	import HomeView from "./views/HomeView.svelte";
	import PackageDetailView from "./views/PackageDetailView.svelte";
	import SearchView from "./views/SearchView.svelte";

	const github = "https://github.com/FriendsOfShopware/shopmon-packages";
	const path = $derived(getCurrentPath());
	const packageMatch = $derived(path.match(/^\/package\/([^/]+)\/([^/]+)\/?$/));
	function decodePackageName(match: RegExpMatchArray): string | null {
		try {
			const parts = match.slice(1).map(decodeURIComponent);
			if (parts.some((part) => /[/\\?#]/.test(part))) return null;
			return parts.join("/");
		} catch {
			return null;
		}
	}

	const packageName = $derived(packageMatch ? decodePackageName(packageMatch) : null);
	const search = $derived(path === "/search" || path === "/search/");
	let listing = $state.raw<PublicPackageListing | null>(null);
	let error = $state(false);
	let lastSyncedAt = $state<number | null>(null);
	let loading = false;

	async function load() {
		if (loading) return;
		loading = true;
		error = false;
		try {
			listing = await fetchPackages();
			lastSyncedAt = listing.lastSyncedAt;
		} catch {
			error = true;
		} finally {
			loading = false;
		}

		// The directory above the sponsors can grow once the results replace the skeleton.
		const sponsors = document.getElementById("sponsors");
		if (
			location.hash === "#sponsors" &&
			sponsors &&
			sponsors.getBoundingClientRect().top < innerHeight
		) {
			await tick();
			sponsors.scrollIntoView();
		}
	}

	$effect(() => {
		if (!packageMatch && !listing) load();
	});
</script>

<svelte:head>
	<title
		>{packageName ?? (search ? "Search Packages" : "Shopware package mirror")} — packages.fos.gg</title
	>
</svelte:head>

<div class="flex min-h-screen flex-col">
	<header class="sticky top-0 z-30 border-b bg-card">
		<div class="page-width flex h-16 items-center justify-between gap-4">
			<div class="flex items-center gap-5 lg:gap-8">
				<a href="/" class="title tracking-tight">packages.<span class="text-brand">fos.gg</span></a>
				<nav
					aria-label="Primary"
					class="label hidden items-center gap-6 text-muted-foreground md:flex"
				>
					<a href="/#packages" class="text-primary">Packages</a>
					<a href="/#why-mirror" class="hover:text-foreground">Why Mirror</a>
					<a href="/#sponsors" class="hover:text-foreground">Sponsors</a>
				</nav>
			</div>
			<div class="flex items-center gap-4">
				{#if lastSyncedAt}<SyncStatus timestamp={lastSyncedAt} />{/if}
				<a href="/#packages" class="label text-primary md:hidden">Packages</a>
				<a href={github} class="label inline-flex items-center gap-1 hover:text-primary">
					GitHub <ExternalLinkIcon class="size-4" />
				</a>
			</div>
		</div>
	</header>

	<main class="flex-1">
		{#if packageName}
			{#key packageName}
				<PackageDetailView {packageName} onsync={(time) => (lastSyncedAt = time)} />
			{/key}
		{:else if packageMatch}
			<div class="page-width py-8">
				<div class="panel px-6 py-16 text-center">
					<p class="text-muted-foreground">This package link is invalid.</p>
					<a href="/#packages" class="mt-4 inline-block text-primary hover:underline">
						All packages
					</a>
				</div>
			</div>
		{:else if search}
			<SearchView {listing} {error} retry={load} />
		{:else}
			<HomeView {listing} {error} retry={load} />
		{/if}
	</main>

	<footer class="border-t bg-card text-muted-foreground">
		<div
			class="page-width flex flex-col items-center justify-between gap-4 py-6 text-center sm:flex-row"
		>
			<p>
				packages.<span class="font-bold text-brand">fos.gg</span> · Maintained by
				<a href="https://friendsofshopware.com" class="hover:underline">FriendsOfShopware</a>
			</p>
			<a href={github} class="label hover:text-foreground">GitHub</a>
		</div>
	</footer>
</div>
