let currentPath = $state(window.location.pathname);

function onPopState(event: PopStateEvent) {
	currentPath = window.location.pathname;
	const scrollY = (event.state as { scrollY?: number } | null)?.scrollY ?? 0;
	requestAnimationFrame(() => window.scrollTo(0, scrollY));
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
	const url = new URL(href, window.location.origin);
	window.history.replaceState({ scrollY: window.scrollY }, "", window.location.href);
	window.history.pushState({}, "", url.pathname + url.search + url.hash);
	currentPath = url.pathname;
	window.scrollTo(0, 0);
}
