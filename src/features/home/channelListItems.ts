import type { Channel } from "../../domain/types";

export const EMPTY_ROW = "__empty__";
export const DISABLED_FAVORITES_HEADER = "__disabled_favorites__";
export type ChannelListItem =
  Channel | typeof EMPTY_ROW | typeof DISABLED_FAVORITES_HEADER;

export const channelListKey = (item: ChannelListItem) =>
  typeof item === "string" ? item : item.id;
