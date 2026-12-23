export type PublicPackage = {
	name: string;
	description: string | null;
	latestVersion: string;
	versions: string[];
	firstMirrorId: number;
	lastMirrorId: number;
	type: string | null;
	license: string | null;
	releasedAt: string | null;
	php: string | null;
	shopwareCore: string | null;
};

export type PublicPackageListing = {
	packages: PublicPackage[];
	totalPackages: number;
	totalVersions: number;
	lastSyncedAt: number | null;
};

export type PackageVersion = {
	version: string;
	php: string | null;
	distReference: string | null;
	releasedAt: string | null;
	shopwareCore: string | null;
};

export type PackageDetail = {
	id: number;
	require: Record<string, string>;
	psr4: Record<string, string | string[]>;
	lastSyncedAt: number | null;
	name: string;
	description: string | null;
	type: string | null;
	homepage: string | null;
	license: string | null;
	latestVersion: string;
	versions: PackageVersion[];
};

export async function fetchPackages(): Promise<PublicPackageListing> {
	const response = await fetch("/api/public/packages");
	if (!response.ok) {
		throw new Error(`Request failed with status ${response.status}`);
	}
	return response.json();
}

export async function fetchPackageDetail(name: string): Promise<PackageDetail | null> {
	const response = await fetch(`/api/public/packages/${name}`);
	if (response.status === 404) {
		return null;
	}
	if (!response.ok) {
		throw new Error(`Request failed with status ${response.status}`);
	}
	return response.json();
}
