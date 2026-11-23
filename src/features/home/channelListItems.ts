import type { Channel } from "../../domain/types";

export const EMPTY_ROW = "__empty__";
export type ChannelListItem = Channel | typeof EMPTY_ROW;

export const channelListKey = (item: ChannelListItem) =>
  typeof item === "string" ? item : item.id;
