<script lang="ts">
	import type { HTMLButtonAttributes } from "svelte/elements";
	import type { Snippet } from "svelte";
	import { cn } from "@/lib/utils";
	import { buttonVariants, type ButtonVariants } from "./variants";

	type Props = HTMLButtonAttributes & {
		variant?: ButtonVariants["variant"];
		size?: ButtonVariants["size"];
		class?: string;
		children?: Snippet;
	};

	let {
		variant = "default",
		size = "default",
		class: className,
		type = "button",
		children,
		...rest
	}: Props = $props();
</script>

<button
	data-slot="button"
	data-variant={variant}
	data-size={size}
	{type}
	class={cn(buttonVariants({ variant, size }), className)}
	{...rest}
>
	{@render children?.()}
</button>
