<script lang="ts">
	import { SearchIcon } from "@lucide/svelte";
	import { Input } from "@/components/ui/input";
	import { getSearchParams, replaceSearch } from "@/lib/router.svelte";

	let { total }: { total?: number } = $props();

	function update(event: Event) {
		const params = new URLSearchParams(getSearchParams());
		const value = (event.currentTarget as HTMLInputElement).value;
		if (value) params.set("q", value);
		else params.delete("q");
		params.delete("page");
		replaceSearch(params);
	}
</script>

<div class="relative flex-1">
	<SearchIcon
		class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
	/>
	<Input
		type="search"
		name="q"
		value={getSearchParams().get("q") ?? ""}
		oninput={update}
		aria-label="Search packages"
		placeholder={`Search ${total ? total.toLocaleString("en-US") + " " : ""}packages by name, vendor, or description…`}
		class="h-auto bg-card py-2 pl-11 shadow-none dark:bg-card {total === undefined
			? 'md:text-[17px]/[26px]'
			: 'md:leading-[22px]'}"
	/>
</div>
