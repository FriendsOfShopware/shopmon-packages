<script lang="ts">
	import { buttonVariants } from "@/components/ui/button";
	import { getCurrentPath } from "@/lib/router.svelte";
	import HomeView from "./views/HomeView.svelte";
	import PackageDetailView from "./views/PackageDetailView.svelte";

	const packageMatch = $derived(
		getCurrentPath().match(/^\/package\/([^/]+)\/([^/]+)\/?$/),
	);
	const packageName = $derived(
		packageMatch
			? `${decodeURIComponent(packageMatch[1])}/${decodeURIComponent(packageMatch[2])}`
			: null,
	);
</script>

<div class="flex min-h-screen flex-col border-t-2 border-t-primary">
	<header class="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-5 sm:px-6">
		<a href="/" class="font-display text-base font-semibold tracking-tight">
			packages<span class="text-primary">.fos.gg</span>
		</a>
		<a
			href="https://github.com/FriendsOfShopware/shopmon-packages"
			class={buttonVariants({ variant: "ghost", size: "sm" })}>GitHub</a
		>
	</header>

	<main class="mx-auto w-full max-w-4xl flex-1 px-4 pb-24 sm:px-6">
		{#if packageName}
			{#key packageName}
				<PackageDetailView {packageName} />
			{/key}
		{:else}
			<HomeView />
		{/if}
	</main>

	<footer class="border-t border-border">
		<div
			class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:px-6"
		>
			<span>
				Maintained by
				<a
					href="https://friendsofshopware.com"
					class="underline underline-offset-2 hover:text-foreground">FriendsOfShopware</a
				>
			</span>
			<span>Not affiliated with shopware AG</span>
		</div>
	</footer>
</div>
