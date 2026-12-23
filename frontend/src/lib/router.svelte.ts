import { tick } from "svelte";

let currentPath = $state(window.location.pathname);

history.scrollRestoration = "manual";

let scrollFrame: number | undefined;
let restoringScroll = false;
let restoreToken = 0;

const cancelRestore = () => {
	restoreToken++;
	restoringScroll = false;
};

window.addEventListener("wheel", cancelRestore, { passive: true });
window.addEventListener("touchstart", cancelRestore, { passive: true });
window.addEventListener(
	"scroll",
	() => {
		if (restoringScroll || scrollFrame !== undefined) {
			return;
		}
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = undefined;
			history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
		});
	},
	{ passive: true },
);

async function onPopState(event: PopStateEvent) {
	const token = ++restoreToken;
	restoringScroll = true;
	currentPath = window.location.pathname;
	const scrollY = (event.state as { scrollY?: number } | null)?.scrollY ?? 0;
	await tick();
	if (token !== restoreToken) {
		return;
	}
	const deadline = performance.now() + 2000;
	const restore = () => {
		if (token !== restoreToken) {
			return;
		}
		window.scrollTo(0, scrollY);
		if (Math.abs(window.scrollY - scrollY) <= 2 || performance.now() > deadline) {
			restoringScroll = false;
			return;
		}
		requestAnimationFrame(restore);
	};
	requestAnimationFrame(restore);
}

window.addEventListener("popstate", onPopState);

document.addEventListener("click", (event) => {
	if (
		event.defaultPrevented ||
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	) {
		return;
	}
	const anchor = (event.target as Element | null)?.closest("a");
	if (!anchor || anchor.target || anchor.hasAttribute("download")) {
		return;
	}
	const href = anchor.getAttribute("href");
	if (!href || !href.startsWith("/") || href.startsWith("//")) {
		return;
	}
	event.preventDefault();
	navigate(href);
});

export function getCurrentPath(): string {
	return currentPath;
}

export function navigate(href: string): void {
	cancelRestore();
	const url = new URL(href, window.location.origin);
	window.history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
	window.history.pushState({}, "", url.pathname + url.search + url.hash);
	currentPath = url.pathname;
	window.scrollTo(0, 0);
}
