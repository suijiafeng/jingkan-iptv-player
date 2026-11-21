import type { Repository } from "../../data/channelRepository";
import { RepositoryError } from "../../data/sql";
import { splitGroups, UNGROUPED } from "../../domain/channelLabels";
import type {
  Channel,
  ChannelCatalogMetadata,
  ChannelQuery,
} from "../../domain/types";
import {
  isTvCctvKey,
  rawTvGroupKey,
  tvCctvAlias,
  type TvChannel,
} from "./tvChannelAliases";

export { rawTvGroupKey, type TvChannel } from "./tvChannelAliases";
export const TV_CCTV_STATE_KEY = "tv.cctvAliases.v1";

interface Recent {
  id: string;
  at: number;
}
interface TvState {
  favorites: Record<string, boolean>;
  recents: Record<string, Recent>;
  aliases: Record<string, string>;
}
interface Snapshot {
  all: Channel[];
  current: Channel[];
  byId: Map<string, Channel>;
  rawKeys: Set<string>;
  keys: Map<string, string>;
  routes: Map<string, Channel[]>;
  favorites: Map<string, boolean>;
  recents: Map<string, Recent>;
  order: Map<string, number>;
  state: TvState;
}
const emptyState = (): TvState => ({ favorites: {}, recents: {}, aliases: {} });
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function readState(value: unknown): TvState {
  const state = emptyState();
  if (!object(value)) return state;
  if (object(value.favorites))
    for (const [key, favorite] of Object.entries(value.favorites))
      if (isTvCctvKey(key) && typeof favorite === "boolean")
        state.favorites[key] = favorite;
  if (object(value.recents))
    for (const [key, recent] of Object.entries(value.recents))
      if (
        isTvCctvKey(key) &&
        object(recent) &&
        typeof recent.id === "string" &&
        typeof recent.at === "number" &&
        Number.isFinite(recent.at) &&
        recent.at >= 0
      )
        state.recents[key] = { id: recent.id, at: recent.at };
  if (object(value.aliases))
    for (const [key, alias] of Object.entries(value.aliases))
      if (key.length <= 8192 && typeof alias === "string" && isTvCctvKey(alias))
        state.aliases[key] = alias;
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
      if (!query.includeInactive && !query.includeDisabled && !row.active)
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
        (Number(row.checkStatus === "unreachable") -
          Number(previous.checkStatus === "unreachable") ||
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
  return rows.slice(offset, end).map((row) => project(snapshot, row));
}

/** TV-only view of sixteen proven services. Raw IDs, rows and library tables stay intact. */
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
        raw.listChannels({ includeVariants: true, includeInactive: true }),
        raw.listChannels({ includeVariants: true, includeDisabled: true }),
        raw.listChannels({ mode: "recent", includeInactive: true }),
        raw.getSetting<unknown>(TV_CCTV_STATE_KEY, emptyState()),
      ]).then(([all, current, recentRows, saved]) => {
        const state = readState(saved);
        const rawGroups = new Map<string, Channel[]>();
        for (const row of all) {
          const key = rawTvGroupKey(row);
          const members = rawGroups.get(key) ?? [];
          members.push(row);
          rawGroups.set(key, members);
        }
        const keys = new Map<string, string>();
        for (const [key, members] of rawGroups) {
          const alias = tvCctvAlias(members[0]);
          // Do not pull an existing group with conflicting feeds into a new alias.
          if (alias && members.every((row) => tvCctvAlias(row) === alias))
            keys.set(key, alias);
        }
        const snapshot: Snapshot = {
          all,
          current,
          keys,
          routes: new Map(),
          state,
          byId: new Map(all.map((row) => [row.id, row])),
          rawKeys: new Set(rawGroups.keys()),
          favorites: new Map(),
          recents: new Map(Object.entries(state.recents)),
          order: new Map(all.map((row, index) => [row.id, index])),
        };
        for (const row of all) {
          const key = keyOf(snapshot, row);
          snapshot.favorites.set(
            key,
            (snapshot.favorites.get(key) ?? false) || row.favorite,
          );
        }
        for (const row of current) {
          const key = keyOf(snapshot, row);
          const routes = snapshot.routes.get(key) ?? [];
          routes.push(row);
          snapshot.routes.set(key, routes);
        }
        for (const [key, favorite] of Object.entries(state.favorites))
          snapshot.favorites.set(key, favorite);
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
    };
    for (const [key, favorite] of snapshot.favorites)
      if (isTvCctvKey(key) && (favorite || Object.hasOwn(state.favorites, key)))
        state.favorites[key] = favorite;
    for (const [key, recent] of snapshot.recents)
      if (isTvCctvKey(key)) state.recents[key] = recent;
    for (const [key, alias] of snapshot.keys) state.aliases[key] = alias;
    if (JSON.stringify(state) !== JSON.stringify(snapshot.state))
      await raw.setSetting(TV_CCTV_STATE_KEY, state);
  };

  const listChannels = async (query: ChannelQuery = {}) =>
    listRows(await read(), query);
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
      const key =
        snapshot.keys.get(requested) ??
        (!snapshot.rawKeys.has(requested)
          ? snapshot.state.aliases[requested]
          : undefined) ??
        requested;
      const preferred = snapshot.recents.get(key)?.id;
      return (snapshot.routes.get(key) ?? [])
        .filter((row) => row.active)
        .sort(
          (left, right) =>
            Number(left.checkStatus === "unreachable") -
              Number(right.checkStatus === "unreachable") ||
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
        if (!isTvCctvKey(key)) return raw.toggleFavorite(id);
        const favorite = !snapshot.favorites.get(key);
        if (favorite && !snapshot.routes.get(key)?.some((item) => item.active))
          throw new RepositoryError("channel_missing");
        await raw.setSetting(TV_CCTV_STATE_KEY, {
          ...snapshot.state,
          favorites: { ...snapshot.state.favorites, [key]: favorite },
        });
        return favorite;
      }),
    clearRecent: () =>
      mutate(async () => {
        const snapshot = await load();
        await raw.setSetting(TV_CCTV_STATE_KEY, {
          ...snapshot.state,
          recents: {},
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
  ]);
  const changing = new Set<PropertyKey>([
    "importSource",
    "refreshSource",
    "renameSource",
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
  return new Proxy(raw, {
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
}
