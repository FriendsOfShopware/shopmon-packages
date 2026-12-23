<script lang="ts">
	import { onMount } from "svelte";
	import { ArrowLeftIcon, ExternalLinkIcon } from "@lucide/svelte";
	import { Badge } from "@/components/ui/badge";
	import { Button } from "@/components/ui/button";
	import { Skeleton } from "@/components/ui/skeleton";
	import CopyButton from "@/components/CopyButton.svelte";
	import { fetchPackageDetail, type PackageDetail } from "@/lib/api";

	let { packageName }: { packageName: string } = $props();

	let detail = $state<PackageDetail | null>(null);
	let notFound = $state(false);
	let error = $state(false);

	const vendor = $derived(packageName.split("/")[0]);
	const shortName = $derived(packageName.split("/").slice(1).join("/"));
	const requireCommand = $derived(`composer require ${packageName}`);

	const hasReleaseDates = $derived(
		detail?.versions.some((version) => version.releasedAt) ?? false,
	);

	// The homepage comes from upstream composer.json; only link to http(s) URLs
	// so a hostile value like "javascript:..." is never rendered as a link.
	const homepage = $derived.by(() => {
		const url = detail?.homepage;
		return url && /^https?:\/\//i.test(url) ? url : null;
	});

	const typeLabels: Record<string, string> = {
		"shopware-platform-plugin": "Plugin",
		"shopware-app": "App",
		"shopware-theme": "Theme",
	};

	function formatDate(iso: string | null) {
		if (!iso) {
			return "—";
		}
		return new Date(iso).toLocaleDateString("en-GB", {
			year: "numeric",
			month: "short",
			day: "numeric",
		});
	}

	async function load() {
		error = false;
		notFound = false;
		detail = null;
		try {
			const result = await fetchPackageDetail(packageName);
			if (result === null) {
				notFound = true;
			} else {
				detail = result;
			}
		} catch {
			error = true;
		}
	}

	onMount(load);
</script>

<div class="py-8 sm:py-10">
	<a
		href="/"
		class="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
	>
		<ArrowLeftIcon class="size-4" />
		All packages
	</a>

	<!-- Loading -->
	{#if !detail && !notFound && !error}
		<div class="mt-8">
			<Skeleton class="h-8 w-1/2" />
			<Skeleton class="mt-3 h-4 w-2/3" />
			<Skeleton class="mt-8 h-32 w-full" />
		</div>
	{:else if notFound}
		<!-- Not found -->
		<div class="mt-8 rounded-xl border border-border bg-card px-6 py-16 text-center">
			<p class="font-mono text-sm">{packageName}</p>
			<p class="mt-2 text-sm text-muted-foreground">
				This package is not mirrored here. It may not be part of any registered token's scope.
			</p>
		</div>
	{:else if error}
		<!-- Error -->
		<div class="mt-8 rounded-xl border border-border bg-card px-6 py-16 text-center">
			<p class="text-sm text-muted-foreground">The package could not be loaded.</p>
			<Button variant="outline" size="sm" class="mt-4" onclick={load}>Try again</Button>
		</div>
	{:else if detail}
		<!-- Title -->
		<div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
			<h1 class="font-mono text-2xl font-medium tracking-tight sm:text-3xl">
				<span class="text-muted-foreground">{vendor}/</span>{shortName}
			</h1>
			<Badge variant="secondary" class="bg-accent font-mono text-accent-foreground">
				{detail.latestVersion}
			</Badge>
		</div>
		{#if detail.description}
			<p class="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">{detail.description}</p>
		{/if}
		<dl class="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
			{#if detail.type}
				<div class="flex gap-1.5">
					<dt>Type</dt>
					<dd class="text-foreground">{typeLabels[detail.type] ?? detail.type}</dd>
				</div>
			{/if}
			{#if detail.license}
				<div class="flex gap-1.5">
					<dt>License</dt>
					<dd class="text-foreground">{detail.license}</dd>
				</div>
			{/if}
			{#if homepage}
				<div class="flex gap-1.5">
					<dt>Homepage</dt>
					<dd>
						<a
							href={homepage}
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1 text-foreground underline underline-offset-2 hover:text-primary"
						>
							{homepage.replace(/^https?:\/\//, "")}
							<ExternalLinkIcon class="size-3" />
						</a>
					</dd>
				</div>
			{/if}
		</dl>

		<!-- Install -->
		<div class="mt-8 flex items-center overflow-hidden rounded-xl bg-terminal shadow-lg">
			<pre
				class="min-w-0 flex-1 overflow-x-auto px-4 py-3 font-mono text-xs text-terminal-foreground"
			><code><span class="text-terminal-muted">$ </span>{requireCommand}</code></pre>
			<div class="pr-2">
				<CopyButton text={requireCommand} label="Copy install command" variant="terminal" />
			</div>
		</div>

		<!-- Versions -->
		<section class="mt-10" aria-label="Versions">
			<h2 class="font-display text-sm font-semibold">
				Versions
				<span class="ml-1 font-sans text-xs font-normal text-muted-foreground">
					{detail.versions.length} mirrored
				</span>
			</h2>
			<div class="mt-3 overflow-hidden rounded-xl border border-border bg-card">
				<table class="w-full text-sm">
					<thead>
						<tr class="border-b border-border text-left text-xs text-muted-foreground">
							<th class="px-4 py-2.5 font-medium">Version</th>
							<th
								class={`px-4 py-2.5 font-medium ${hasReleaseDates ? "hidden sm:table-cell" : "text-right"}`}
							>
								Shopware core
							</th>
							{#if hasReleaseDates}
								<th class="px-4 py-2.5 text-right font-medium">Released</th>
							{/if}
						</tr>
					</thead>
					<tbody>
						{#each detail.versions as version, index (version.version)}
							<tr
								class="border-b border-border transition-colors last:border-b-0 hover:bg-accent/40"
							>
								<td class="px-4 py-2.5 font-mono text-xs">
									{version.version}
									{#if index === 0}
										<Badge
											variant="secondary"
											class="ml-2 bg-accent text-[10px] text-accent-foreground"
										>
											latest
										</Badge>
									{/if}
								</td>
								<td
									class={`px-4 py-2.5 font-mono text-xs text-muted-foreground ${hasReleaseDates ? "hidden sm:table-cell" : "text-right"}`}
								>
									{version.shopwareCore ?? "—"}
								</td>
								{#if hasReleaseDates}
									<td class="px-4 py-2.5 text-right text-xs text-muted-foreground">
										{formatDate(version.releasedAt)}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
</div>
