export const mirrorUrl = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
	? "https://packages.fos.gg"
	: window.location.origin;

export const shopmonSetupUrl =
	window.location.hostname === "packages.staging.fos.gg"
		? "https://shopmon.staging.fos.gg/app/shops"
		: "https://shopmon.fos.gg/app/shops";
