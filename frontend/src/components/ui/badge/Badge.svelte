<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import type { Snippet } from "svelte";
	import { cn } from "@/lib/utils";
	import { badgeVariants, type BadgeVariants } from "./variants";

	type Props = HTMLAttributes<HTMLDivElement> & {
		variant?: BadgeVariants["variant"];
		class?: string;
		children?: Snippet;
	};

	let { variant = "default", class: className, children, ...rest }: Props = $props();
</script>

<div data-slot="badge" class={cn(badgeVariants({ variant }), className)} {...rest}>
	{@render children?.()}
</div>
