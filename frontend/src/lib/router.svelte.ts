import { tick } from "svelte";

let currentUrl = $state.raw(new URL(window.location.href));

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
	currentUrl = new URL(window.location.href);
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
	return currentUrl.pathname;
}

export function getSearchParams(): URLSearchParams {
	return currentUrl.searchParams;
}

// Keep the current filters shareable without adding a history entry per keystroke.
export function replaceSearch(params: URLSearchParams): void {
	const url = new URL(currentUrl);
	url.search = params.toString();
	history.replaceState(history.state, "", url);
	currentUrl = url;
}

export async function navigate(href: string): Promise<void> {
	cancelRestore();
	const url = new URL(href, window.location.origin);
	window.history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
	window.history.pushState({}, "", url.pathname + url.search + url.hash);
	currentUrl = url;
	await tick();
	if (currentUrl !== url) return;
	const section = document.getElementById(url.hash.slice(1));
	if (section) {
		section.scrollIntoView();
	} else {
		window.scrollTo(0, 0);
	}
}
