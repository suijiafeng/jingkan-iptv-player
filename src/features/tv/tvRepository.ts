import type { Repository } from "../../data/channelRepository";
import { RepositoryError } from "../../data/sql";
import { splitGroups, UNGROUPED } from "../../domain/channelLabels";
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

export { rawTvGroupKey, type TvChannel } from "./tvChannelAliases";
export const TV_CCTV_STATE_KEY = "tv.cctvAliases.v1";
const sourceRepositories = new WeakMap<Repository, Repository>();

/** Management reads raw source identities; writes retain TV cache/library safeguards. */
export function getTvSourceRepository(repository: Repository): Repository {
  return sourceRepositories.get(repository) ?? repository;
}

interface Recent {
  id: string;
  at: number;
}
interface MemberState {
  favorite: boolean;
  recent?: Recent;
}
interface TvState {
  favorites: Record<string, boolean>;
  recents: Record<string, Recent>;
  aliases: Record<string, string>;
  /** Only groups with saved user state; never a copy of the whole channel list. */
  members: Record<string, MemberState>;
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
  recents: Map<string, Recent>;
  order: Map<string, number>;
  state: TvState;
}
const emptyState = (): TvState => ({
  favorites: {},
  recents: {},
  aliases: {},
  members: {},
});
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function readState(value: unknown): TvState {
  const state = emptyState();
  if (!object(value)) return state;
  if (object(value.favorites))
    for (const [key, favorite] of Object.entries(value.favorites))
      if (isTvChannelKey(key) && typeof favorite === "boolean")
        state.favorites[key] = favorite;
  if (object(value.recents))
    for (const [key, recent] of Object.entries(value.recents))
      if (
        isTvChannelKey(key) &&
        object(recent) &&
        typeof recent.id === "string" &&
        typeof recent.at === "number" &&
        Number.isFinite(recent.at) &&
        recent.at >= 0
      )
        state.recents[key] = { id: recent.id, at: recent.at };
  if (object(value.aliases))
    for (const [key, alias] of Object.entries(value.aliases))
      if (
        key.length <= 8192 &&
        typeof alias === "string" &&
        isTvChannelKey(alias)
      )
        state.aliases[key] = alias;
  if (object(value.members))
    for (const [key, member] of Object.entries(value.members)) {
      if (
        key.length > 8192 ||
        !object(member) ||
        typeof member.favorite !== "boolean"
      )
        continue;
      const recent = member.recent;
      state.members[key] = {
        favorite: member.favorite,
        ...(object(recent) &&
        typeof recent.id === "string" &&
        typeof recent.at === "number" &&
        Number.isFinite(recent.at) &&
        recent.at >= 0
          ? { recent: { id: recent.id, at: recent.at } }
          : {}),
      };
    }
  return state;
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
    lastPlayedAt: snapshot.recents.get(key)?.at ?? row.lastPlayedAt,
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
        ? logicalUnavailableWindow(
            (snapshot.routes.get(channel.groupKey!) ?? []).filter(
              (route) => route.active,
            ),
            now,
          )
        : null,
    };
  });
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

  const load = async (): Promise<Snapshot> => {
    if (!pending) {
      const epoch = generation;
      const request = Promise.all([
        raw.listChannels({
          includeVariants: true,
          includeInactive: true,
          includeHidden: true,
        }),
        raw.listChannels({
          includeVariants: true,
          includeDisabled: true,
          includeHidden: true,
        }),
        raw.listChannels({
          mode: "recent",
          includeInactive: true,
          includeHidden: true,
        }),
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
          recents: new Map(Object.entries(state.recents)),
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
            member.recent.at > (snapshot.recents.get(key)?.at ?? -1)
          )
            snapshot.recents.set(key, member.recent);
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
        for (const row of recentRows) {
          const key = keyOf(snapshot, row);
          const before = snapshot.recents.get(key);
          if (
            row.lastPlayedAt !== null &&
            (!before || row.lastPlayedAt >= before.at)
          )
            snapshot.recents.set(key, { id: row.id, at: row.lastPlayedAt });
        }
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
  function mutate<T>(task: () => Promise<T>): Promise<T> {
    const result = mutations.then(async () => {
      invalidate();
      try {
        return await task();
      } finally {
        invalidate();
      }
    });
    mutations = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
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
    listChannelSources: async (requested) => {
      const snapshot = await read();
      const now = Date.now();
      const key = resolveKey(snapshot, requested);
      const preferred = snapshot.recents.get(key)?.id;
      return (snapshot.routes.get(key) ?? [])
        .filter((row) => row.active)
        .sort(
          (left, right) =>
            Number(isConfirmedUnavailable(left, now)) -
              Number(isConfirmedUnavailable(right, now)) ||
            Number(right.id === preferred) - Number(left.id === preferred) ||
            Number(left.qualityRank != null) -
              Number(right.qualityRank != null) ||
            (left.qualityRank ?? 0) - (right.qualityRank ?? 0) ||
            (snapshot.order.get(left.id) ?? 0) -
              (snapshot.order.get(right.id) ?? 0),
        )
        .map((row) => project(snapshot, row));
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
  ]);
  const changing = new Set<PropertyKey>([
    "importSource",
    "refreshSource",
    "renameSource",
    "saveSourceEdit",
    "setSourceEnabled",
    "deleteSource",
    "setSourceLanguages",
    "saveLookedUpLanguages",
    "saveCheckResults",
    "recordRecent",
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
