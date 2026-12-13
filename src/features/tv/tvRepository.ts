import type { Repository } from "../../data/channelRepository";
import { RepositoryError } from "../../data/sql";
import { splitGroups, UNGROUPED } from "../../domain/channelLabels";
import { uniqueStreams } from "../../domain/channelSources";
import {
  isConfirmedUnavailable,
  logicalUnavailableWindow,
} from "../../domain/channelAvailability";
import type {
  Channel,
  ChannelCatalogMetadata,
  ChannelQuery,
} from "../../domain/types";
import { rawTvGroupKey, type TvChannel } from "./tvChannelAliases";
import {
  buildTvGroupKeys,
  isTvChannelKey,
  matchesTvNameKey,
} from "./tvChannelNames";

import {
  emptyState,
  readState,
  TV_CCTV_STATE_KEY,
  type Recent,
  type TvState,
} from "./tvLibraryState";
export { rawTvGroupKey, type TvChannel } from "./tvChannelAliases";
export { TV_CCTV_STATE_KEY } from "./tvLibraryState";
const sourceRepositories = new WeakMap<Repository, Repository>();

/** Management reads raw source identities; writes retain TV cache/library safeguards. */
export function getTvSourceRepository(repository: Repository): Repository {
  return sourceRepositories.get(repository) ?? repository;
}

/** Read only the explicitly saved route. The TV directory can be built afterward. */
export async function loadTvResumeChannel(
  repository: Repository,
  saved: { id?: string; groupKey?: string },
): Promise<Channel | undefined> {
  if (typeof saved.id !== "string" || !saved.id || !saved.groupKey)
    return undefined;
  const row = await getTvSourceRepository(repository).getChannel(saved.id, {
    rawGroups: true,
  });
  if (!row?.active || rawTvGroupKey(row) !== saved.groupKey) return undefined;
  const supersededFailure =
    row.checkedAt !== null && (row.lastPlayableAt ?? -1) >= row.checkedAt;
  return isConfirmedUnavailable(row) && !supersededFailure ? undefined : row;
}

interface Snapshot {
  all: Channel[];
  current: Channel[];
  byId: Map<string, Channel>;
  rawKeys: Set<string>;
  rawGroups: Map<string, Channel[]>;
  keys: Map<string, string>;
  routes: Map<string, Channel[]>;
  favorites: Map<string, boolean>;
  savedRecents: Map<string, Recent>;
  recents: Map<string, Recent>;
  order: Map<string, number>;
  state: TvState;
}
const keyOf = (snapshot: Snapshot, row: Channel) =>
  snapshot.keys.get(rawTvGroupKey(row)) ?? rawTvGroupKey(row);

function project(snapshot: Snapshot, row: Channel): TvChannel {
  const key = keyOf(snapshot, row);
  return {
    ...row,
    rawGroupKey: rawTvGroupKey(row),
    groupKey: key,
    favorite: snapshot.favorites.get(key) ?? row.favorite,
    lastPlayedAt: snapshot.recents.get(key)?.at ?? null,
  };
}

function selectedRows(snapshot: Snapshot, query: ChannelQuery): Channel[] {
  return (query.includeInactive ? snapshot.all : snapshot.current).filter(
    (row) => {
      if (!query.includeHidden && row.visible === false) return false;
      if (
        !query.includeInactive &&
        !query.includeDisabled &&
        row.sourceEnabled === false
      )
        return false;
      if (query.sourceId && row.sourceId !== query.sourceId) return false;
      if (query.groupName !== undefined) {
        const group = query.groupName || UNGROUPED;
        if (!splitGroups(row.groupName).includes(group)) return false;
      }
      for (const [values, required] of [
        [row.countries, query.country],
        [row.languages, query.language],
      ] as const) {
        if (required === "" && values?.length) return false;
        if (required && !values?.includes(required)) return false;
      }
      if (
        query.search?.trim() &&
        !row.name.toLowerCase().includes(query.search.trim().toLowerCase())
      )
        return false;
      const key = keyOf(snapshot, row);
      if (query.mode === "favorites" && !snapshot.favorites.get(key))
        return false;
      if (query.mode === "recent" && !snapshot.recents.has(key)) return false;
      return true;
    },
  );
}

function listRows(snapshot: Snapshot, query: ChannelQuery = {}): TvChannel[] {
  const now = Date.now();
  const candidates = selectedRows(snapshot, query);
  const order = (row: Channel) =>
    snapshot.order.get(row.id) ?? Number.MAX_SAFE_INTEGER;
  let rows = candidates;
  if (!query.includeVariants) {
    const groups = new Map<string, Channel>();
    for (const row of candidates) {
      const key = keyOf(snapshot, row);
      const previous = groups.get(key);
      const preferred =
        query.mode === "recent" ? snapshot.recents.get(key)?.id : undefined;
      const compare =
        previous &&
        (Number(isConfirmedUnavailable(row, now)) -
          Number(isConfirmedUnavailable(previous, now)) ||
          (preferred
            ? Number(previous.id === preferred) - Number(row.id === preferred)
            : 0) ||
          Number(row.qualityRank == null) -
            Number(previous.qualityRank == null) ||
          (row.qualityRank ?? 0) - (previous.qualityRank ?? 0) ||
          order(row) - order(previous));
      if (!previous || (compare !== undefined && compare < 0))
        groups.set(key, row);
    }
    rows = [...groups.values()];
  }
  rows.sort(
    (left, right) =>
      (query.mode === "recent"
        ? (snapshot.recents.get(keyOf(snapshot, right))?.at ?? 0) -
          (snapshot.recents.get(keyOf(snapshot, left))?.at ?? 0)
        : 0) || order(left) - order(right),
  );
  const offset = Math.max(0, query.offset ?? 0);
  const end =
    query.limit === undefined || query.limit < 0
      ? undefined
      : offset + query.limit;
  return rows.slice(offset, end).map((row) => {
    const channel = project(snapshot, row);
    if (query.includeVariants) return channel;
    return {
      ...channel,
      groupUnavailable: isConfirmedUnavailable(row, now)
        ? savedUnavailableWindow(
            snapshot.routes.get(channel.groupKey!) ?? [],
            now,
          )
        : null,
    };
  });
}

function savedUnavailableWindow(routes: readonly Channel[], now: number) {
  const activeRoutes = routes.filter((route) => route.active);
  const recovered = activeRoutes.some(
    ({ lastPlayableAt, checkedAt }) =>
      lastPlayableAt != null && checkedAt != null && lastPlayableAt >= checkedAt,
  );
  return recovered ? null : logicalUnavailableWindow(activeRoutes, now);
}

/** TV-only aliases and conservative same-name groups. Raw library identities stay intact. */
export function createTvRepository(raw: Repository): Repository {
  let generation = 0;
  let pending: Promise<Snapshot> | undefined;
  let mutations: Promise<void> = Promise.resolve();
  const invalidate = () => {
    generation++;
    pending = undefined;
  };
  const readRecentRows = () =>
    raw.listChannels({
      rawGroups: true,
      mode: "recent",
      includeInactive: true,
      includeHidden: true,
    });

  const updateRecents = (snapshot: Snapshot, rows: readonly Channel[]) => {
    const recents = new Map(snapshot.savedRecents);
    for (const row of rows) {
      const key = keyOf(snapshot, row);
      if (
        row.lastPlayedAt !== null &&
        row.lastPlayedAt >= (recents.get(key)?.at ?? -1)
      )
        recents.set(key, { id: row.id, at: row.lastPlayedAt });
    }
    snapshot.recents = recents;
  };

  const load = async (): Promise<Snapshot> => {
    if (!pending) {
      const epoch = generation;
      const request = Promise.all([
        raw.listChannels({
          rawGroups: true,
          includeVariants: true,
          includeInactive: true,
          includeHidden: true,
        }),
        raw.listChannels({
          rawGroups: true,
          includeVariants: true,
          includeDisabled: true,
          includeHidden: true,
        }),
        readRecentRows(),
        raw.getSetting<unknown>(TV_CCTV_STATE_KEY, emptyState()),
      ]).then(([all, current, recentRows, saved]) => {
        const state = readState(saved);
        const rawGroups = new Map<string, Channel[]>();
        const memberFavorites = new Map<string, boolean>();
        for (const row of all) {
          const key = rawTvGroupKey(row);
          const members = rawGroups.get(key) ?? [];
          members.push(row);
          rawGroups.set(key, members);
        }
        const keys = buildTvGroupKeys(rawGroups);
        const snapshot: Snapshot = {
          all,
          current,
          keys,
          routes: new Map(),
          state,
          byId: new Map(all.map((row) => [row.id, row])),
          rawKeys: new Set(rawGroups.keys()),
          rawGroups,
          favorites: new Map(),
          savedRecents: new Map(Object.entries(state.recents)),
          recents: new Map(),
          order: new Map(all.map((row, index) => [row.id, index])),
        };
        for (const row of all) {
          const key = keyOf(snapshot, row);
          const member = state.members[rawTvGroupKey(row)];
          snapshot.favorites.set(
            key,
            (snapshot.favorites.get(key) ?? false) ||
              (member?.favorite ?? row.favorite),
          );
          if (member)
            memberFavorites.set(
              key,
              (memberFavorites.get(key) ?? false) || member.favorite,
            );
          if (
            member?.recent &&
            member.recent.at > (snapshot.savedRecents.get(key)?.at ?? -1)
          )
            snapshot.savedRecents.set(key, member.recent);
        }
        for (const row of current) {
          const key = keyOf(snapshot, row);
          const routes = snapshot.routes.get(key) ?? [];
          routes.push(row);
          snapshot.routes.set(key, routes);
        }
        for (const [key, favorite] of memberFavorites)
          snapshot.favorites.set(key, favorite);
        for (const [key, favorite] of Object.entries(state.favorites))
          if (!memberFavorites.has(key)) snapshot.favorites.set(key, favorite);
        updateRecents(snapshot, recentRows);
        return snapshot;
      });
      pending = request;
      try {
        const snapshot = await request;
        return epoch === generation ? snapshot : load();
      } catch (error) {
        if (pending === request) pending = undefined;
        if (epoch !== generation) return load();
        throw error;
      }
    }
    const epoch = generation;
    const snapshot = await pending;
    return epoch === generation ? snapshot : load();
  };
  const read = async (): Promise<Snapshot> => {
    const before = mutations;
    await before;
    const snapshot = await load();
    return before === mutations ? snapshot : read();
  };
  function queueMutation<T>(task: () => Promise<T>): Promise<T> {
    const result = mutations.then(task);
    mutations = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  function mutate<T>(task: () => Promise<T>): Promise<T> {
    return queueMutation(async () => {
      invalidate();
      try {
        return await task();
      } finally {
        invalidate();
      }
    });
  }
  function updatePlaybackState<T>(
    write: () => Promise<T>,
    update: (snapshot: Snapshot, result: T) => Promise<void>,
  ): Promise<T> {
    return queueMutation(async () => {
      const result = await write();
      if (pending) {
        try {
          await update(await pending, result);
        } catch {
          // The write succeeded. Rebuild on the next read if the cache could not be updated.
          invalidate();
        }
      }
      return result;
    });
  }
  const preserve = async () => {
    const snapshot = await load();
    const state: TvState = {
      favorites: { ...snapshot.state.favorites },
      recents: { ...snapshot.state.recents },
      aliases: { ...snapshot.state.aliases },
      members: { ...snapshot.state.members },
    };
    for (const [key, favorite] of snapshot.favorites)
      if (
        isTvChannelKey(key) &&
        (favorite || Object.hasOwn(state.favorites, key))
      )
        state.favorites[key] = favorite;
    for (const [key, recent] of snapshot.recents)
      if (isTvChannelKey(key)) state.recents[key] = recent;
    for (const [rawKey, rows] of snapshot.rawGroups) {
      const key = keyOf(snapshot, rows[0]);
      const favorite = snapshot.favorites.get(key) ?? false;
      const recent = snapshot.recents.get(key);
      if (
        (!isTvChannelKey(key) && !state.members[rawKey]) ||
        (!favorite &&
          !recent &&
          !Object.hasOwn(state.favorites, key) &&
          !state.members[rawKey])
      )
        continue;
      state.members[rawKey] = { favorite, ...(recent ? { recent } : {}) };
      if (isTvChannelKey(key)) state.aliases[rawKey] = key;
    }
    if (JSON.stringify(state) !== JSON.stringify(snapshot.state))
      await raw.setSetting(TV_CCTV_STATE_KEY, state);
  };

  const listChannels = async (query: ChannelQuery = {}) =>
    listRows(await read(), query);
  const resolveKey = (snapshot: Snapshot, requested: string): string => {
    const current = snapshot.keys.get(requested);
    if (current) return current;
    if (snapshot.rawKeys.has(requested) || snapshot.routes.has(requested))
      return requested;
    const previous = snapshot.state.aliases[requested] ?? requested;
    if (snapshot.routes.has(previous)) return previous;
    const remaining = new Set<string>();
    for (const [rawKey, alias] of Object.entries(snapshot.state.aliases)) {
      const rows = snapshot.rawGroups.get(rawKey);
      if (alias === previous && rows && matchesTvNameKey(previous, rows))
        remaining.add(keyOf(snapshot, rows[0]));
    }
    return remaining.size === 1 ? [...remaining][0] : requested;
  };
  const overrides: Partial<Repository> = {
    listChannels,
    countChannels: async (query = {}) =>
      (await listChannels({ ...query, limit: undefined, offset: undefined }))
        .length,
    listFavorites: () => listChannels({ mode: "favorites" }),
    listRecent: () => listChannels({ mode: "recent" }),
    recordRecent: async (id) => {
      await updatePlaybackState(
        () => raw.recordRecentWithCleanup(id),
        async (snapshot, removed) => {
          if (removed) invalidate();
          else updateRecents(snapshot, await readRecentRows());
        },
      );
    },
    rememberPlayableStream: (id, url, playable) =>
      updatePlaybackState(
        () => raw.rememberPlayableStream(id, url, playable),
        async (snapshot, changed) => {
          if (!changed) return;
          const row = snapshot.byId.get(id);
          const fresh = await raw.getChannel(id);
          if (!row || !fresh || row.streamUrl !== fresh.streamUrl) {
            invalidate();
            return;
          }
          const route = snapshot.routes
            .get(keyOf(snapshot, row))
            ?.find((candidate) => candidate.id === id);
          const playback = {
            lastPlayableAt: fresh.lastPlayableAt,
            lastPlaybackFailureAt: fresh.lastPlaybackFailureAt,
          };
          Object.assign(row, playback);
          if (route) Object.assign(route, playback);
        },
      ),
    getChannel: async (id) => {
      const snapshot = await read();
      const row = snapshot.byId.get(id);
      return row ? project(snapshot, row) : null;
    },
    listChannelCatalogMetadata: async (
      query = {},
    ): Promise<ChannelCatalogMetadata[]> => {
      const snapshot = await read();
      return selectedRows(snapshot, query).map((row) => ({
        groupKey: keyOf(snapshot, row),
        sourceId: row.sourceId,
        name: row.name,
        groupName: row.groupName,
        tvgId: row.tvgId,
        countries: row.countries ?? [],
        languages: row.languages ?? [],
      }));
    },
    listChannelSources: async (requested, keepId) => {
      const snapshot = await read();
      const now = Date.now();
      const key = resolveKey(snapshot, requested);
      const preferred = snapshot.recents.get(key)?.id;
      const rows = (snapshot.routes.get(key) ?? [])
        .filter((row) => row.active)
        .sort(
          (left, right) =>
            Number(isConfirmedUnavailable(left, now)) -
              Number(isConfirmedUnavailable(right, now)) ||
            (right.lastPlayableAt ?? -1) - (left.lastPlayableAt ?? -1) ||
            Number(right.id === preferred) - Number(left.id === preferred) ||
            Number(left.qualityRank != null) -
              Number(right.qualityRank != null) ||
            (left.qualityRank ?? 0) - (right.qualityRank ?? 0) ||
            (snapshot.order.get(left.id) ?? 0) -
              (snapshot.order.get(right.id) ?? 0),
        );
      return uniqueStreams(rows, keepId).map((row) => project(snapshot, row));
    },
    toggleFavorite: (id) =>
      mutate(async () => {
        const snapshot = await load();
        const row = snapshot.byId.get(id);
        if (!row) throw new RepositoryError("channel_missing");
        const key = keyOf(snapshot, row);
        if (!isTvChannelKey(key) && !snapshot.state.members[rawTvGroupKey(row)])
          return raw.toggleFavorite(id);
        const favorite = !snapshot.favorites.get(key);
        if (favorite && !snapshot.routes.get(key)?.some((item) => item.active))
          throw new RepositoryError("channel_missing");
        const members = { ...snapshot.state.members };
        const aliases = { ...snapshot.state.aliases };
        for (const [rawKey, rows] of snapshot.rawGroups)
          if (keyOf(snapshot, rows[0]) === key) {
            const recent = snapshot.recents.get(key);
            members[rawKey] = { favorite, ...(recent ? { recent } : {}) };
            if (isTvChannelKey(key)) aliases[rawKey] = key;
          }
        await raw.setSetting(TV_CCTV_STATE_KEY, {
          ...snapshot.state,
          favorites: isTvChannelKey(key)
            ? { ...snapshot.state.favorites, [key]: favorite }
            : snapshot.state.favorites,
          members,
          aliases,
        });
        return favorite;
      }),
    clearRecent: () =>
      mutate(async () => {
        const snapshot = await load();
        await raw.setSetting(TV_CCTV_STATE_KEY, {
          ...snapshot.state,
          recents: {},
          members: Object.fromEntries(
            Object.entries(snapshot.state.members).map(([key, member]) => [
              key,
              { favorite: member.favorite },
            ]),
          ),
        });
        await raw.clearRecent();
      }),
    setSetting: (key, value) =>
      key === TV_CCTV_STATE_KEY
        ? mutate(() => raw.setSetting(key, value))
        : raw.setSetting(key, value),
  };
  const preserving = new Set<PropertyKey>([
    "refreshSource",
    "setSourceEnabled",
    "deleteSource",
    "setSourceLanguages",
    "saveLookedUpLanguages",
    "saveSourceEdit",
    "saveSourceSettings",
  ]);
  const changing = new Set<PropertyKey>([
    "importSource",
    "refreshSource",
    "renameSource",
    "saveSourceEdit",
    "saveSourceSettings",
    "setSourceEnabled",
    "deleteSource",
    "setSourceLanguages",
    "saveLookedUpLanguages",
    "saveCheckResults",
    "recordRecent",
    "recordRecentWithCleanup",
    "rememberPlayableStream",
    "removeRecent",
    "clearRecent",
    "clearAll",
    "restoreBackup",
  ]);
  const bound = new Map<PropertyKey, unknown>();
  const projected = new Proxy(raw, {
    get(target, property) {
      if (Object.hasOwn(overrides, property))
        return Reflect.get(overrides, property);
      if (bound.has(property)) return bound.get(property);
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      const method = changing.has(property)
        ? (...args: unknown[]) =>
            mutate(async () => {
              if (preserving.has(property)) await preserve();
              return Reflect.apply(value, target, args);
            })
        : value.bind(target);
      bound.set(property, method);
      return method;
    },
  });
  const sourceMethods = new Map<PropertyKey, unknown>();
  sourceRepositories.set(
    projected,
    new Proxy(raw, {
      get(target, property) {
        if (changing.has(property)) return Reflect.get(projected, property);
        if (sourceMethods.has(property)) return sourceMethods.get(property);
        const value = Reflect.get(target, property, target);
        const method = typeof value === "function" ? value.bind(target) : value;
        sourceMethods.set(property, method);
        return method;
      },
    }),
  );
  return projected;
}
