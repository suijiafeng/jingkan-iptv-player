import { parseDeclaredQuality } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";

// These fourteen exact aliases were present in the imported Free-TV/Gather lists.
// Other CCTV services, regional feeds and similarly named stations are untouched.
const CCTV_NAMES: Readonly<Record<string, string>> = {
  "1": "综合",
  "2": "财经",
  "3": "综艺",
  "6": "电影",
  "7": "国防军事",
  "8": "电视剧",
  "9": "纪录",
  "10": "科教",
  "11": "戏曲",
  "12": "社会与法",
  "13": "新闻",
  "14": "少儿",
  "15": "音乐",
  "17": "农业农村",
};
// These services are the Mandarin feeds, not other Chinese language versions.
const CHINESE_LANGUAGES = new Set(["zh", "cmn"]);

export interface TvChannel extends Channel {
  /** Original identity for persistence and compatibility with older TV versions. */
  rawGroupKey: string;
}

export const rawTvGroupKey = (channel: Channel): string =>
  "rawGroupKey" in channel && typeof channel.rawGroupKey === "string"
    ? channel.rawGroupKey
    : (channel.groupKey ?? channel.id);

export function isTvCctvKey(key: string): boolean {
  return key.startsWith("tv:cctv:") && Object.hasOwn(CCTV_NAMES, key.slice(8));
}

export function tvCctvAlias(channel: Channel): string | null {
  const id = /^CCTV(\d+)(?:\.cn(?:@([A-Za-z0-9-]+))?)?$/i.exec(
    channel.tvgId ?? "",
  );
  if (!id || !Object.hasOwn(CCTV_NAMES, id[1])) return null;
  if (id[2] && !parseDeclaredQuality(id[2])) return null;
  if (channel.countries?.some((country) => country.toUpperCase() !== "CN"))
    return null;
  if (
    channel.languages?.some(
      (language) =>
        !CHINESE_LANGUAGES.has(language.toLowerCase().split("-")[0]),
    )
  )
    return null;

  const name = channel.name.normalize("NFKC").replace(/\s+/gu, "");
  const station = /^CCTV[-‐‑‒–—―]?(\d+)(.*)$/i.exec(name);
  if (!station || station[1] !== id[1]) return null;
  // The public list marks CCTV-6 this way; it describes access, not another feed.
  let suffix = station[2].replace(/\[Geo-blocked\]$/i, "");
  // Strip only explicit quality decorations at the end, never '+' or feed names.
  for (;;) {
    const quality =
      /(?:\(([^()]+)\)|\[([^\[\]]+)\]|(FHD|UHD|HD|SD|4K|8K|\d{3,4}p))$/i.exec(
        suffix,
      );
    if (
      !quality ||
      (!parseDeclaredQuality(quality[1] ?? quality[2] ?? quality[3]) &&
        // CCTV-9's verified SD entry uses interlaced rather than progressive video.
        (quality[1] ?? quality[2])?.toLowerCase() !== "576i")
    )
      break;
    suffix = suffix.slice(0, quality.index);
  }
  if (suffix !== "" && suffix !== CCTV_NAMES[id[1]]) return null;
  return `tv:cctv:${id[1]}`;
}
