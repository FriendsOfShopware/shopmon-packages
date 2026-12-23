<script lang="ts">
	import { onMount } from "svelte";
	import { ArrowLeftIcon, ExternalLinkIcon } from "@lucide/svelte";
	import { Badge } from "@/components/ui/badge";
	import { Button } from "@/components/ui/button";
	import { Skeleton } from "@/components/ui/skeleton";
	import CopyButton from "@/components/CopyButton.svelte";
	import DependencyCard from "@/components/DependencyCard.svelte";
	import JsonPanel from "@/components/JsonPanel.svelte";
	import VersionTable from "@/components/VersionTable.svelte";
	import { fetchPackageDetail, type PackageDetail } from "@/lib/api";
	import { mirrorUrl } from "@/lib/mirror";
	import { releaseDate } from "@/lib/packages";

	let {
		packageName,
		onsync,
	}: {
		packageName: string;
		onsync: (timestamp: number | null) => void;
	} = $props();

	let detail = $state.raw<PackageDetail | null>(null);
	let notFound = $state(false);
	let error = $state(false);
	let tab = $state(0);
	const tabs = $derived([
		`Versions (${detail?.versions.length ?? 0})`,
		"Dependencies & Autoload",
		"composer.json",
	]);
	const latest = $derived(detail?.versions[0]);
	const archive = $derived(`${mirrorUrl}/download/${packageName}/${detail?.latestVersion}`);
	const requirements = $derived(detail?.require ?? {});
	const namespaces = $derived(detail?.psr4 ?? {});
	const count = $derived(Object.keys(requirements).length);

	const requireCommand = $derived.by(() => {
		const release = detail?.latestVersion.match(/^v?(\d+)\.(\d+)\.(\d+)(?:\.\d+)?$/i);
		const constraint = release && release[1] !== "0" ? `:^${release[1]}.${release[2]}` : "";
		return `composer require ${packageName}${constraint}`;
	});

	const homepage = $derived.by(() => {
		const value = detail?.homepage;
		if (!value || !/^https?:\/\//i.test(value) || !URL.canParse(value)) return null;
		return new URL(value);
	});

	const composer = $derived.by(() => {
		if (!detail || !latest) return "";
		const licenses = detail.license?.split(", ");
		return JSON.stringify(
			{
				name: detail.name,
				description: detail.description ?? undefined,
				version: detail.latestVersion,
				type: detail.type ?? undefined,
				license: licenses?.length === 1 ? licenses[0] : licenses,
				homepage: homepage?.href,
				time: latest.releasedAt ?? undefined,
				require: count ? requirements : undefined,
				autoload: Object.keys(namespaces).length ? { "psr-4": namespaces } : undefined,
				dist: { url: archive, type: "zip", reference: latest.distReference ?? undefined },
			},
			null,
			2,
		);
	});

	function changeTab(event: KeyboardEvent) {
		if (event.key === "ArrowRight") tab = (tab + 1) % tabs.length;
		else if (event.key === "ArrowLeft") tab = (tab + tabs.length - 1) % tabs.length;
		else if (event.key === "Home") tab = 0;
		else if (event.key === "End") tab = tabs.length - 1;
		else return;
		event.preventDefault();
		document.getElementById(`tab-${tab}`)?.focus();
	}

	async function load() {
		error = false;
		try {
			detail = await fetchPackageDetail(packageName);
			notFound = detail === null;
			if (detail) onsync(detail.lastSyncedAt);
		} catch {
			error = true;
		}
	}

	onMount(load);
</script>

<div class="page-width flex flex-col gap-8 py-8">
	<a
		href="/#packages"
		class="label inline-flex items-center gap-1 self-start text-muted-foreground hover:text-primary"
	>
		<ArrowLeftIcon class="size-[18px]" /> All packages
	</a>

	{#if notFound}
		<div class="panel px-6 py-16 text-center">
			<p class="font-mono wrap-anywhere">{packageName}</p>
			<p class="mt-2 text-muted-foreground">
				This package is not mirrored here. It may not be part of any registered token's scope.
			</p>
		</div>
	{:else if error}
		<div class="panel px-6 py-16 text-center" role="alert">
			<p class="text-muted-foreground">The package could not be loaded.</p>
			<Button variant="outline" size="sm" class="mt-4" onclick={load}>Try again</Button>
		</div>
	{:else if !detail}
		<div role="status" aria-label="Loading package">
			<Skeleton class="h-8 w-1/2" />
			<Skeleton class="mt-3 h-4 w-2/3" />
			<Skeleton class="mt-8 h-32 w-full" />
		</div>
	{:else}
		<section class="flex flex-col gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="headline font-mono text-[22px]/7 wrap-anywhere sm:text-[28px]/[34px]">
					{detail.name}
				</h1>
				<Badge>{detail.latestVersion}</Badge>
				{#if detail.type}<Badge variant="secondary">{detail.type}</Badge>{/if}
				{#if detail.license}<Badge variant="success">{detail.license}</Badge>{/if}
			</div>
			{#if detail.description}<p class="lead wrap-anywhere">{detail.description}</p>{/if}
			<div
				class="flex items-center justify-between gap-4 rounded-md border border-terminal-header bg-terminal px-4 py-4 text-terminal-foreground sm:px-6"
			>
				<div
					class="flex min-w-0 gap-2 font-mono text-[13px]/5 font-medium tracking-[-0.2px] sm:text-[15px]/[22px]"
				>
					<span class="text-terminal-muted select-none">$</span>
					<code class="min-w-0 wrap-anywhere">{requireCommand}</code>
				</div>
				<CopyButton
					text={requireCommand}
					label="Copy composer require command"
					caption="Copy"
					variant="terminal"
				/>
			</div>
		</section>

		<div class="grid items-start gap-8 lg:grid-cols-12">
			<div class="flex min-w-0 flex-col gap-6 lg:col-span-8">
				<div
					class="flex gap-1 border-b max-sm:justify-between"
					role="tablist"
					aria-label="Package detail sections"
				>
					{#each tabs as label, i}
						<button
							role="tab"
							id={`tab-${i}`}
							aria-selected={tab === i}
							aria-controls="detail-panel"
							tabindex={tab === i ? 0 : -1}
							onclick={() => (tab = i)}
							onkeydown={changeTab}
							class="label border-b-2 border-transparent px-1 py-2 text-muted-foreground hover:text-foreground focus-visible:-outline-offset-2 aria-selected:border-primary aria-selected:text-primary max-sm:text-xs sm:px-4"
						>
							{#if i === 1}
								Dependencies<span class="max-sm:sr-only"> &amp; Autoload</span>
							{:else}
								{label}
							{/if}
						</button>
					{/each}
				</div>

				<div
					id="detail-panel"
					role="tabpanel"
					aria-labelledby={`tab-${tab}`}
					class="flex flex-col gap-4"
				>
					{#if tab === 0}
						<VersionTable versions={detail.versions} />
						<div class="grid gap-4 md:grid-cols-2">
							<DependencyCard
								title={`Require (${detail.latestVersion})`}
								note={`${count} ${count === 1 ? "constraint" : "constraints"}`}
								entries={requirements}
							/>
							<DependencyCard title="Autoload (PSR-4)" note="psr-4" entries={namespaces} />
						</div>
					{:else if tab === 1}
						<DependencyCard title="Runtime Requirements" entries={requirements} />
						<DependencyCard title="PSR-4 Namespace Mapping" entries={namespaces} />
					{:else}
						<JsonPanel
							title={`composer.json (${detail.latestVersion})`}
							json={composer}
							caption="Copy JSON"
						/>
						<p class="text-muted-foreground">
							Public metadata for the latest mirrored version. The archive uses the mirror URL.
						</p>
					{/if}
				</div>
			</div>

			<aside class="flex min-w-0 flex-col gap-6 wrap-anywhere lg:col-span-4">
				<article class="panel p-4 sm:p-6">
					<header class="mb-4 flex items-center justify-between">
						<h2 class="title">Package Metadata</h2>
						{#if detail.id}<span class="mono-sm text-muted-foreground">ID #{detail.id}</span>{/if}
					</header>
					<dl class="divide-y">
						<div class="metadata">
							<dt>Type</dt>
							<dd class="mono-sm">{detail.type ?? "—"}</dd>
						</div>
						<div class="metadata">
							<dt>License</dt>
							<dd class="mono-sm">{detail.license ?? "—"}</dd>
						</div>
						<div class="metadata">
							<dt>Published</dt>
							<dd class="mono-sm">{releaseDate(latest?.releasedAt ?? null, true)}</dd>
						</div>
						{#if homepage}
							<div class="metadata">
								<dt>Homepage</dt>
								<dd>
									<a
										href={homepage.href}
										rel="noopener noreferrer"
										class="label-sm inline-flex items-center gap-1 text-primary hover:underline"
									>
										{homepage.host}
										<ExternalLinkIcon class="size-3.5 shrink-0" />
									</a>
								</dd>
							</div>
						{/if}
					</dl>
				</article>
				<article class="panel p-4 sm:p-6">
					<header class="mb-4 flex items-center justify-between">
						<h2 class="title">Distribution Archive</h2>
						<Badge variant="secondary">zip</Badge>
					</header>
					<dl class="divide-y">
						{#if latest?.distReference}
							<div class="metadata">
								<dt>Reference</dt>
								<dd class="flex items-center gap-1">
									<code class="mono-sm">{latest.distReference}</code>
									<CopyButton text={latest.distReference} label="Copy dist reference" />
								</dd>
							</div>
						{/if}
						<div class="py-2">
							<dt>Edge Mirror URL</dt>
							<dd class="mono-sm mt-1 rounded-sm bg-muted p-2 break-all">{archive}</dd>
						</div>
					</dl>
				</article>
			</aside>
		</div>
	{/if}
</div>

<style>
	.metadata {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-block: 0.5rem;
		text-align: right;
	}
	dt {
		color: var(--muted-foreground);
		flex-shrink: 0;
	}
</style>
