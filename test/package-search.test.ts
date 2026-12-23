import { describe, expect, it } from "vitest";
import type { PublicPackage } from "../frontend/src/lib/api";
import {
  composerRequireCommand,
  filterPackages,
  searchPackages,
} from "../frontend/src/lib/packages";

describe("Composer install commands", () => {
  it("quotes the entire package argument to preserve the caret in cmd.exe", () => {
    expect(composerRequireCommand("store/plugin", "1.2.7")).toBe(
      'composer require "store/plugin:^1.2"',
    );
    expect(composerRequireCommand("store/plugin", "v2.10.3.0")).toBe(
      'composer require "store/plugin:^2.10"',
    );
  });

  it("keeps commands without a stable constraint unchanged", () => {
    for (const version of [undefined, "dev-main", "0.3.1", "1.2.0-rc1"]) {
      expect(composerRequireCommand("store/plugin", version)).toBe("composer require store/plugin");
    }
  });
});

const plugin: PublicPackage = {
  name: "store/tools",
  description: null,
  latestVersion: "1.1.0",
  firstMirrorId: 1,
  lastMirrorId: 4,
  versions: ["1.1.0", "1.0.0"],
  type: "shopware-platform-plugin",
  license: "MIT, GPL-3.0",
  releasedAt: null,
  shopwareCore: "~6.7.0",
  php: ">=8.3",
};
const bundle: PublicPackage = {
  ...plugin,
  name: "example/library",
  description: "Development tools",
  firstMirrorId: 3,
  lastMirrorId: 3,
  versions: ["1.1.0"],
  type: "symfony-bundle",
  license: "proprietary",
  shopwareCore: "~6.6.0",
};

describe("package search", () => {
  it("ranks names above descriptions and separates new packages from recently synced ones", () => {
    const packages = [bundle, plugin];
    expect(searchPackages(packages, " Tools ", "relevance")).toEqual([plugin, bundle]);
    expect(searchPackages(packages, "", "new")).toEqual([bundle, plugin]);
    expect(searchPackages(packages, "", "updated")).toEqual([plugin, bundle]);
    expect(searchPackages(packages, "", "versions")).toEqual([plugin, bundle]);
    expect(packages).toEqual([bundle, plugin]);
  });

  it("combines selected constraints and counts alternatives within each group", () => {
    const params = new URLSearchParams("shopwareCore=~6.6.0&shopwareCore=~6.7.0&license=MIT");
    const { results, filters } = filterPackages([plugin, bundle], params);
    expect(results).toEqual([plugin]);
    expect(filters.find((group) => group.key === "license")?.options).toEqual([
      ["MIT", 1],
      ["GPL-3.0", 1],
      ["proprietary", 1],
    ]);
    expect(filters.find((group) => group.key === "shopwareCore")?.options).toContainEqual([
      "~6.6.0",
      0,
    ]);
    params.set("type", "symfony-bundle");
    expect(filterPackages([plugin, bundle], params).results).toEqual([]);
  });
});
