import { isTvChannelKey } from "./tvChannelNames";

export const TV_CCTV_STATE_KEY = "tv.cctvAliases.v1";

export interface Recent {
  id: string;
  at: number;
}
interface MemberState {
  favorite: boolean;
  recent?: Recent;
}
export interface TvState {
  favorites: Record<string, boolean>;
  recents: Record<string, Recent>;
  aliases: Record<string, string>;
  /** Only groups with saved user state; never a copy of the whole channel list. */
  members: Record<string, MemberState>;
}
export const emptyState = (): TvState => ({
  favorites: {},
  recents: {},
  aliases: {},
  members: {},
});
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function readState(value: unknown): TvState {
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
