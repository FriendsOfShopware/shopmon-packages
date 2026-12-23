import type { PublicPackage } from "./api";

export function composerRequireCommand(name: string, version?: string) {
	const release = version?.match(/^v?(\d+)\.(\d+)\.(\d+)(?:\.\d+)?$/i);
	if (!release || release[1] === "0") return `composer require ${name}`;

	// Windows Command Prompt consumes an unquoted caret as an escape character.
	return `composer require "${name}:^${release[1]}.${release[2]}"`;
}

export function versionCount(pkg: PublicPackage) {
	return `${pkg.versions.length.toLocaleString("en-US")} ${pkg.versions.length === 1 ? "version" : "versions"}`;
}

export function releaseDate(iso: string | null, withTime = false) {
	if (!iso || Number.isNaN(Date.parse(iso))) return "—";
	const utc = new Date(iso).toISOString();
	return withTime ? utc.slice(0, 16).replace("T", " ") + " UTC" : utc.slice(0, 10);
}

export function searchPackages(packages: PublicPackage[], query: string, sort: string) {
	const needle = query.trim().toLowerCase();
	const results = packages.filter(
		(pkg) =>
			!needle ||
			pkg.name.toLowerCase().includes(needle) ||
			pkg.description?.toLowerCase().includes(needle),
	);

	if (sort === "new") return results.sort((a, b) => b.firstMirrorId - a.firstMirrorId);
	if (sort === "updated") return results.sort((a, b) => b.lastMirrorId - a.lastMirrorId);
	if (sort === "versions") return results.sort((a, b) => b.versions.length - a.versions.length);
	if (!needle) return results;

	function rank(pkg: PublicPackage) {
		const name = pkg.name.toLowerCase();
		if (name === needle || name.split("/")[1] === needle) return 0;
		if (name.startsWith(needle) || name.includes("/" + needle)) return 1;
		return name.includes(needle) ? 2 : 3;
	}

	return results.sort((a, b) => rank(a) - rank(b));
}

const facets = [
	{ key: "shopwareCore", label: "Shopware Core", prefix: "shopware/core " },
	{ key: "php", label: "PHP Version", prefix: "php " },
	{ key: "license", label: "License", prefix: "" },
	{ key: "type", label: "Package Type", prefix: "" },
] as const;
export type Facet = (typeof facets)[number]["key"];

export function filterPackages(matches: PublicPackage[], params: URLSearchParams) {
	const groups = facets.map((facet) => ({
		...facet,
		selected: params.getAll(facet.key),
	}));
	function values(pkg: PublicPackage, key: Facet) {
		const value = pkg[key];
		if (!value) return [];
		return key === "license" ? value.split(", ") : [value];
	}

	// Combine alternatives within one facet, but require a match in every selected group.
	function accepts(pkg: PublicPackage, except?: Facet) {
		return groups.every(
			({ key, selected }) =>
				key === except ||
				!selected.length ||
				values(pkg, key).some((value) => selected.includes(value)),
		);
	}

	const filters = groups.map((group) => {
		const counts = new Map<string, number>(group.selected.map((value) => [value, 0]));
		for (const pkg of matches) {
			if (!accepts(pkg, group.key)) continue;
			for (const value of values(pkg, group.key)) {
				counts.set(value, (counts.get(value) ?? 0) + 1);
			}
		}
		return { ...group, options: [...counts].sort((a, b) => b[1] - a[1]) };
	});

	return { filters, results: matches.filter((pkg) => accepts(pkg)) };
}
