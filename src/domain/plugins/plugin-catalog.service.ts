import type {
    CommunityPlugin,
    CommunityPluginManifest,
    CommunityPluginUpdateRequest,
    ManifestFirebotVersion,
} from "@crowbartools/firebot-types";
import {
    OFFICIAL_PLUGIN_GITHUB_ORGS,
    type CachedPlugin,
    type PluginSearchOptions,
    type PluginSearchSortMode,
    type PluginVersionWithManifest,
} from "./plugin-types";
import { Octokit } from "@octokit/rest";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import tar from "tar-stream";
import Fuse from "fuse.js";
import { Injectable, Logger } from "@nestjs/common";
import { ICacheService } from "../cache/cache-service.interface";
import { createGunzip } from "node:zlib";
import sortVersionStrings from "../util/sort-versions";
import { PluginStatsService } from "./plugin-stats.service";

const PLUGIN_MANIFEST_OWNER = "crowbartools";
const PLUGIN_MANIFEST_REPO = "firebot-plugins";
const PLUGIN_MANIFEST_BRANCH = "main";

const PLUGIN_CACHE_KEY = "plugin-cache";
const PLUGIN_CACHE_CHECK_INTERVAL = 5 * 60 * 1000; // Every 5 minutes

// Tarball has files inside a root folder with repo name/SHA
const PLUGIN_MANIFEST_TARBALL_FILENAME_REGEX = /^(.*)\/manifests\/(.*)\/(.*)\/(.*)\/manifest.json$/i

export interface PluginCacheEntry {
    commitHash: string;
    checkedAt: number;
    plugins: CachedPlugin[];
}

@Injectable()
export class PluginCatalogService {
    constructor(
        private readonly cache: ICacheService<PluginCacheEntry>,
        private readonly pluginStats: PluginStatsService,
    ) { }

    private readonly _logger = new Logger(PluginCatalogService.name);
    private _octokit = new Octokit();
    private _refreshingPromise: Promise<PluginCacheEntry | undefined> | undefined;

    async searchPlugins(options: PluginSearchOptions): Promise<{ items: CommunityPlugin[], total: number }> {
        const pluginCache = await this.getPlugins();
        let plugins = pluginCache.map(r => {
            const latest = this.getLatestCompatiblePluginVersion(r.versions, options.firebotVersion);
            return latest != null
                ? {
                    author: r.author,
                    name: r.name,
                    version: latest.version,
                    manifest: latest.manifest
                } as CommunityPlugin
                : null;
        }).filter(r => r != null);

        if (options.category != null) {
            plugins = plugins.filter(p =>
                (p.manifest).category === options.category
            );
        }

        if (options.features?.length) {
            plugins = plugins.filter(p =>
                p.manifest.features?.some(f => options.features!.includes(f))
            );
        }

        if (options.official === true) {
            plugins = plugins.filter(p => this.isOfficialPlugin(p.manifest));
        }

        const query = options.query?.trim();
        if (query?.length) {
            const fuse = new Fuse(plugins, {
                keys: [
                    "author",
                    "name",
                    "manifest.name",
                    "manifest.author",
                    "manifest.description",
                    "manifest.tags"
                ],
                threshold: 0.3 // We still want fuzzy, but pretty close
            });
            plugins = fuse.search(query).map(r => r.item);
        }

        const sorted = await this.sortPlugins(plugins, options.sortBy);

        const start = (options.page - 1) * options.pageSize;
        return {
            items: sorted.slice(start, start + options.pageSize),
            total: sorted.length
        };
    }

    async checkPluginsForUpdates(request: CommunityPluginUpdateRequest): Promise<CommunityPlugin[]> {
        const pluginCache = await this.getPlugins();
        const availableUpdates: CommunityPlugin[] = [];

        for (const currentPlugin of request.plugins) {
            const plugin = pluginCache.find(p => p.author === currentPlugin.author && p.name === currentPlugin.name);
            if (plugin) {
                const latestVersion = this.getLatestCompatiblePluginVersion(
                    plugin.versions,
                    request.firebotVersion
                );

                if (latestVersion && this.isLatestVersionNewer(latestVersion.version, currentPlugin.version)) {
                    availableUpdates.push({
                        author: currentPlugin.author,
                        name: currentPlugin.name,
                        version: latestVersion.version,
                        manifest: latestVersion.manifest
                    });
                }
            }
        }

        return availableUpdates;
    }

    async pluginVersionExists(author: string, name: string, version: string): Promise<boolean> {
        const pluginCache = await this.getPlugins();
        const plugin = pluginCache.find(p => p.author === author && p.name === name);
        return plugin?.versions.some(v => v.version === version) ?? false;
    }

    async refreshCache(): Promise<void> {
        await this.refresh(true);
    }

    /**
     * Grab the list of cached plugins, refreshing the cache if needed
     */
    private async getPlugins(): Promise<CachedPlugin[]> {
        const entry = await this.cache.get(PLUGIN_CACHE_KEY);

        // if there's no cached plugins, refresh the cache and wait for it to complete
        if (!entry?.plugins.length) {
            return (await this.refresh())?.plugins ?? [];
        }

        // if the cache is stale, refresh it in the background but don't wait for it
        if (Date.now() - entry.checkedAt >= PLUGIN_CACHE_CHECK_INTERVAL) {
            void this.refresh();
        }

        return entry.plugins;
    }

    private refresh(force = false): Promise<PluginCacheEntry | undefined> {
        this._refreshingPromise ??= this.checkForChanges(force).finally(() => {
            this._refreshingPromise = undefined;
        });
        return this._refreshingPromise;
    }

    private async checkForChanges(force: boolean): Promise<PluginCacheEntry | undefined> {
        try {
            const existingEntry = await this.cache.get(PLUGIN_CACHE_KEY);

            if (existingEntry) {
                // mark as checked immediately so other instances don't also check
                await this.cache.set(PLUGIN_CACHE_KEY, { ...existingEntry, checkedAt: Date.now() });
            }

            const commitHash = await this.getCurrentCommitHash();

            if (!force && existingEntry?.plugins.length && existingEntry.commitHash === commitHash) {
                return existingEntry;
            }

            const updatedEntry: PluginCacheEntry = {
                commitHash,
                checkedAt: Date.now(),
                plugins: await this.downloadPlugins(commitHash)
            };
            await this.cache.set(PLUGIN_CACHE_KEY, updatedEntry);

            return updatedEntry;
        } catch (error) {
            this._logger.error(`Failed to refresh plugin cache: ${error}`);
            return undefined;
        }
    }

    private async downloadPlugins(hash: string): Promise<CachedPlugin[]> {
        const tarballFetchResponse = await fetch(`https://api.github.com/repos/${PLUGIN_MANIFEST_OWNER}/${PLUGIN_MANIFEST_REPO}/tarball/${hash}`);

        if (!tarballFetchResponse.ok || !tarballFetchResponse.body) {
            throw new Error(`Tarball download failed with status ${tarballFetchResponse.status}`);
        }

        // Extract
        const extract = tar.extract();
        Readable.fromWeb(tarballFetchResponse.body).pipe(createGunzip()).pipe(extract);

        // Iterate through manifests and add to the list
        const plugins: CachedPlugin[] = [];

        for await (const entry of extract) {
            if (entry.header.type === "file" && PLUGIN_MANIFEST_TARBALL_FILENAME_REGEX.test(entry.header.name)) {
                // Plugin manifests in the tarball are in the format:
                // owner-repo-sha/manifests/{author}/{pluginName}/{pluginVersion}/manifest.json
                const [_, __, author, pluginName, pluginVersion] = entry.header.name.split("/");
                let manifestContentsRaw = "";

                entry.on("data", (chunk) => {
                    manifestContentsRaw += chunk;
                });
                await finished(entry);

                const manifest = JSON.parse(manifestContentsRaw) as CommunityPluginManifest;

                const existingEntry = plugins.find(p => p.author === author && p.name === pluginName);

                if (existingEntry) {
                    existingEntry.versions.push({
                        version: pluginVersion,
                        manifest
                    });
                } else {
                    plugins.push({
                        author,
                        name: pluginName,
                        versions: [{
                            version: pluginVersion,
                            manifest
                        }]
                    });
                }
            }
        }

        return plugins;
    }

    private async sortPlugins(
        plugins: CommunityPlugin[],
        sortBy: PluginSearchSortMode
    ): Promise<CommunityPlugin[]> {
        switch (sortBy) {
            case "popular": {
                const downloads = await this.pluginStats.getDownloadTotals();
                return plugins.toSorted((a, b) =>
                    ((downloads.get(`${b.author}/${b.name}`) ?? 0) - (downloads.get(`${a.author}/${a.name}`) ?? 0))
                    || a.manifest.name.localeCompare(b.manifest.name)
                );
            }
            case "recently-updated":
                return plugins.toSorted((a, b) =>
                    (Date.parse(b.manifest.releaseDate) || 0) - (Date.parse(a.manifest.releaseDate) || 0)
                );
            case "name":
                return plugins.toSorted((a, b) =>
                    a.manifest.name.localeCompare(b.manifest.name, undefined, { sensitivity: "base" })
                );
        }
    }

    private async getCurrentCommitHash(): Promise<string> {
        const branch = await this._octokit.repos.getBranch({
            owner: PLUGIN_MANIFEST_OWNER,
            repo: PLUGIN_MANIFEST_REPO,
            branch: PLUGIN_MANIFEST_BRANCH
        });
        return branch.data.commit.sha;
    }

    private meetsFirebotVersionRequirement(
        current: ManifestFirebotVersion,
        min?: ManifestFirebotVersion,
        max?: ManifestFirebotVersion
    ): boolean {
        // No limits, all good
        if (min == null && max == null) {
            return true;
        }

        if (min != null) {
            if (current.major < min.major) {
                return false;
            }

            if (current.major === min.major) {
                if (min.minor != null && (current.minor ?? 0) < min.minor) {
                    return false;
                }

                if (min.minor != null && (current.minor ?? 0) === min.minor) {
                    if (min.patch != null && (current.patch ?? 0) < min.patch) {
                        return false;
                    }
                }
            }
        }

        if (max != null) {
            if (current.major > max.major) {
                return false;
            }

            if (current.major === max.major) {
                if (max.minor != null && (current.minor ?? 0) > max.minor) {
                    return false;
                }

                if (max.minor != null && (current.minor ?? 0) === max.minor) {
                    if (max.patch != null && (current.patch ?? 0) > max.patch) {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    private getLatestCompatiblePluginVersion(
        pluginVersions: Array<PluginVersionWithManifest>,
        firebotVersion: ManifestFirebotVersion
    ): { version: string, manifest: CommunityPluginManifest } | null {
        const sortedVersionList = pluginVersions
            // Sort them in reverse so we get latest one first
            .toSorted((a, b) => sortVersionStrings(b.version, a.version));

        for (const pluginVersion of sortedVersionList) {
            if (this.meetsFirebotVersionRequirement(
                firebotVersion,
                pluginVersion.manifest.minimumFirebotVersion,
                pluginVersion.manifest.maximumFirebotVersion
            )) {
                return pluginVersion;
            }
        }

        return null;
    }

    private isLatestVersionNewer(latestVersion: string, currentVersion: string): boolean {
        // If they're the same, it's not newer. It's the same.
        if (latestVersion === currentVersion) {
            return false;
        }

        // This is stupid, but it works. We put the versions in an array, sort it in reverse,
        // and if the latest version is first, it's newer.
        const newerVersion = [latestVersion, currentVersion]
            .sort((a, b) => sortVersionStrings(b, a))[0];

        if (currentVersion === newerVersion) {
            return false;
        }

        return true;
    }

    private isOfficialPlugin(manifest: CommunityPluginManifest): boolean {
        const repoOwner = manifest.repo
            ?.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\//i)?.[1]
            ?.toLowerCase();

        return repoOwner != null && (OFFICIAL_PLUGIN_GITHUB_ORGS as readonly string[]).includes(repoOwner);
    }
}
