import { t } from "../i18n/core";
import type {
  ImportIssue,
  ImportIssueReason,
  ImportPreview,
  ParsedChannel,
} from "./types";
import { normalizeRemoteUrl, UrlValidationError } from "./url";
import { normalizeGroups } from "./channelLabels";
import {
  countryFromIptvOrgId,
  normalizeCountries,
  normalizeLanguages,
} from "./channelFacets";
import {
  declaredDimensions,
  parseDeclaredQuality,
  qualityFromIptvOrgId,
} from "./channelSources";
import {
  isPlaylistUpdateTimestamp,
  looksLikeTxtPlaylist,
  parseTxtLine,
  splitPlaylistRoutes,
} from "./txtPlaylist";

// 8 MiB 足以容纳完整 iptv-org 索引（约 2.5 MiB、超过 1.1 万条），并留有余量；
// 解析时文本保存在内存中，因此仍需限制大小。
export const M3U_LIMITS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  maxLineBytes: 64 * 1024,
  maxEntries: 20_000,
  yieldEveryLines: 200,
});
const HLS_STRUCTURE_TAG =
  /^#EXT-X-(?:TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE|STREAM-INF|I-FRAME-STREAM-INF|MEDIA|KEY|MAP|BYTERANGE|PLAYLIST-TYPE|ENDLIST|PART-INF|PART|SERVER-CONTROL)(?=[:\s]|$)/i;
export const MAX_MIB = M3U_LIMITS.maxBytes / 1024 / 1024;
export type M3UErrorCode =
  | "empty"
  | "missing_header"
  | "invalid_encoding"
  | "too_large"
  | "line_too_long"
  | "too_many_entries"
  | "hls_playlist"
  | "no_channels"
  | "cancelled";
export class M3UParseError extends Error {
  constructor(
    public readonly code: M3UErrorCode,
    public readonly privateNetworkBlocked = false,
  ) {
    super(
      {
        empty: t("playlist.parse.empty"),
        missing_header: t("playlist.parse.format"),
        invalid_encoding: t("playlist.parse.encoding"),
        too_large: t("playlist.parse.tooLarge", {
          maxMiB: MAX_MIB,
        }),
        line_too_long: t("playlist.parse.lineTooLong"),
        too_many_entries: t("playlist.parse.tooManyEntries"),
        hls_playlist: t("playlist.parse.streamInsteadOfPlaylist"),
        no_channels: t("playlist.parse.noChannels"),
        cancelled: t("playlist.parse.cancelled"),
      }[code],
    );
    this.name = "M3UParseError";
  }
}

export interface ParseM3UOptions {
  /** 最终的网络节目单 URL，绝不能是本地文件 URI。 */
  baseUrl?: string;
  signal?: AbortSignal;
  /** 测试可注入调度器；生产环境会让出执行权给事件循环。 */
  yieldControl?: () => Promise<void>;
}

/** 同时校验代理对；有损解码后出现 U+FFFD 时，保守地拒绝该文本。 */
export function utf8ByteLength(value: string): number {
  let length = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0xfffd) throw new M3UParseError("invalid_encoding");
    if (code < 0x80) length += 1;
    else if (code < 0x800) length += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(++index);
      if (!(low >= 0xdc00 && low <= 0xdfff))
        throw new M3UParseError("invalid_encoding");
      length += 4;
    } else if (code >= 0xdc00 && code <= 0xdfff)
      throw new M3UParseError("invalid_encoding");
    else length += 3;
  }
  return length;
}

interface PendingChannel {
  name: string;
  groupName: string;
  tvgId: string | null;
  logoUrl: string | null;
  countries: string[];
  languages: string[];
  qualityLabel: string | null;
  qualityRank: number | null;
  line: number;
}
interface Candidate extends PendingChannel {
  streamUrl: string;
}

function parseExtinf(line: string, lineNumber: number): PendingChannel | null {
  let quote = "";
  let comma = -1;
  for (let position = 8; position < line.length; position += 1) {
    const char = line[position];
    if (
      (char === '"' || char === "'") &&
      (position === 0 || line[position - 1] !== "\\")
    ) {
      if (!quote) quote = char;
      else if (quote === char) quote = "";
    }
    if (char === "," && !quote) {
      comma = position;
      break;
    }
  }
  if (comma < 0 || quote) return null;
  const attributes: Record<string, string> = {};
  const prefix = line.slice(8, comma);
  const attribute =
    /([\w-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attribute.exec(prefix))) {
    attributes[match[1].toLowerCase()] = (
      match[2] ??
      match[3] ??
      match[4] ??
      ""
    )
      .replace(/\\(["'\\])/g, "$1")
      .trim();
  }
  const tvgId = attributes["tvg-id"] || null;
  const declared =
    attributes["tvg-quality"] ||
    attributes["video-quality"] ||
    attributes.resolution ||
    attributes.quality;
  // 尺寸只用于展示，保留原有的元数据排序规则。
  const quality = parseDeclaredQuality(declared) ?? qualityFromIptvOrgId(tvgId);
  return {
    name:
      line.slice(comma + 1).trim() || attributes["tvg-name"] || "未命名频道",
    groupName: normalizeGroups(attributes["group-title"]),
    tvgId,
    // 加载远程图片需要另行取得应用内知情许可。
    logoUrl: attributes["tvg-logo"] || null,
    // 显式属性优先；否则只能使用符合 iptv-org 格式的 tvg-id
    // 其列表已不再带有 tvg-country，因此由此提供国家。
    countries: ((explicit) =>
      explicit.length ? explicit : countryFromIptvOrgId(attributes["tvg-id"]))(
      normalizeCountries(attributes["tvg-country"] || attributes.country),
    ),
    languages: normalizeLanguages(
      attributes["tvg-language"] || attributes.language,
    ),
    qualityLabel: declaredDimensions(declared) ?? quality?.label ?? null,
    qualityRank: quality?.rank ?? null,
    line: lineNumber,
  };
}

const M3U_HEADER = /^#EXTM3U(?:\s|$)/i;

/**
 * 解析带或不带 #EXTM3U 头的 M3U；只有 #EXTINF 行足以表明格式时，
 * 才允许省略头部。其它情况按 TXT 频道列表解析。
 */
function detectFormat(text: string): "m3u" | "txt" {
  const firstLine = text
    .replace(/^\uFEFF/, "")
    .trimStart()
    .split("\n", 1)[0];
  if (M3U_HEADER.test(firstLine.trim()) || /^\s*#EXTINF:/im.test(text))
    return "m3u";
  if (looksLikeTxtPlaylist(text)) return "txt";
  throw new M3UParseError("missing_header");
}

/** 有长度上限的 M3U 和 TXT 频道目录文本解析器，不是流媒体下载器，不会发起网络请求。 */
export async function parseM3U(
  text: string,
  options: ParseM3UOptions = {},
): Promise<ImportPreview> {
  const checkCancelled = () => {
    if (options.signal?.aborted) throw new M3UParseError("cancelled");
  };
  checkCancelled();
  if (!text.trim()) throw new M3UParseError("empty");
  if (text.length > M3U_LIMITS.maxBytes) throw new M3UParseError("too_large");
  const baseUrl = options.baseUrl
    ? normalizeRemoteUrl(options.baseUrl)
    : undefined;
  const yieldControl =
    options.yieldControl ??
    (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const issues: ImportIssue[] = [];
  const issueCounts: ImportPreview["issueCounts"] = {};
  const candidates: Candidate[] = [];
  let privateNetworkBlocked = false;
  const stats = {
    valid: 0,
    duplicates: 0,
    ignored: 0,
    total: 0,
    http: 0,
    bytes: 0,
    lines: 0,
  };
  const format = detectFormat(text);
  let pending: PendingChannel | "timestamp" | null = null;
  let headerSeen = false;
  // TXT：最近一条“名称,#genre#”所指定的分组。
  let txtGroup = normalizeGroups(undefined);
  const addIssue = (line: number, reason: ImportIssueReason) => {
    issueCounts[reason] = (issueCounts[reason] ?? 0) + 1;
    if (issues.length < 100) issues.push({ line, reason });
    if (reason === "duplicate") stats.duplicates += 1;
    else stats.ignored += 1;
  };
  const countEntry = () => {
    stats.total += 1;
    if (stats.total > M3U_LIMITS.maxEntries)
      throw new M3UParseError("too_many_entries");
  };
  const addCandidate = (
    channel: PendingChannel,
    address: string,
    lineNumber: number,
  ) => {
    try {
      const streamUrl = normalizeRemoteUrl(address, baseUrl);
      candidates.push({ ...channel, streamUrl });
    } catch (error) {
      if (error instanceof UrlValidationError && error.privateNetworkBlocked)
        privateNetworkBlocked = true;
      addIssue(
        lineNumber,
        error instanceof UrlValidationError ? error.code : "invalid_url",
      );
    }
  };
  const readTxtLine = (line: string, lineNumber: number) => {
    const parsed = parseTxtLine(line);
    if (parsed.kind === "comment") return;
    if (parsed.kind === "group") {
      txtGroup = normalizeGroups(parsed.name);
      return;
    }
    if (parsed.kind === "invalid") {
      countEntry();
      addIssue(lineNumber, "invalid_extinf");
      return;
    }
    if (isPlaylistUpdateTimestamp(txtGroup, parsed.name)) return;
    // 保留独立线路，频道列表和来源编辑器在读取时按逻辑频道展示。
    for (const address of parsed.urls) {
      countEntry();
      addCandidate(
        {
          name: parsed.name,
          groupName: txtGroup,
          tvgId: null,
          logoUrl: null,
          countries: [],
          languages: [],
          qualityLabel: null,
          qualityRank: null,
          line: lineNumber,
        },
        address,
        lineNumber,
      );
    }
  };
  let start = 0;
  while (start < text.length) {
    checkCancelled();
    const end = text.indexOf("\n", start);
    const hasNewline = end >= 0;
    const rawLine = text.slice(start, hasNewline ? end : text.length);
    const bytes = utf8ByteLength(rawLine);
    if (bytes > M3U_LIMITS.maxLineBytes)
      throw new M3UParseError("line_too_long");
    stats.bytes += bytes + (hasNewline ? 1 : 0);
    if (stats.bytes > M3U_LIMITS.maxBytes) throw new M3UParseError("too_large");
    stats.lines += 1;
    const lineNumber = stats.lines;
    const line = rawLine.replace(/^\uFEFF/, "").trim();
    start = hasNewline ? end + 1 : text.length;
    if (stats.lines % M3U_LIMITS.yieldEveryLines === 0) {
      await yieldControl();
      checkCancelled();
    }
    if (!line) continue;
    if (format === "txt") {
      readTxtLine(line, lineNumber);
      continue;
    }
    if (!headerSeen && M3U_HEADER.test(line)) {
      headerSeen = true;
      continue;
    }
    headerSeen = true;
    // 只有定义 HLS 媒体列表或主列表的标签才会使文件被拒绝；
    // 手工编辑的频道目录中，零散的 #EXT-X-* 行会被忽略。
    if (HLS_STRUCTURE_TAG.test(line)) throw new M3UParseError("hls_playlist");
    if (/^#EXTINF:/i.test(line)) {
      if (pending && pending !== "timestamp")
        addIssue(pending.line, "dangling_extinf");
      pending = parseExtinf(line, lineNumber);
      if (
        pending &&
        isPlaylistUpdateTimestamp(pending.groupName, pending.name)
      ) {
        pending = "timestamp";
        continue;
      }
      countEntry();
      if (!pending) addIssue(lineNumber, "invalid_extinf");
      continue;
    }
    if (line.startsWith("#")) continue;
    if (!pending) {
      countEntry();
      addIssue(lineNumber, "missing_extinf");
      continue;
    }
    if (pending !== "timestamp") {
      for (const [index, address] of splitPlaylistRoutes(line).entries()) {
        if (index > 0) countEntry();
        addCandidate(pending, address, lineNumber);
      }
    }
    pending = null;
  }
  if (pending && pending !== "timestamp")
    addIssue(pending.line, "dangling_extinf");
  const idUrls = new Map<string, Set<string>>();
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (candidate.tvgId) {
      const urls = idUrls.get(candidate.tvgId) ?? new Set<string>();
      urls.add(candidate.streamUrl);
      idUrls.set(candidate.tvgId, urls);
    }
    if (index > 0 && index % M3U_LIMITS.yieldEveryLines === 0) {
      await yieldControl();
      checkCancelled();
    }
  }
  const identities = new Set<string>();
  const channels: ParsedChannel[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    // 使用完整的规范化 URL，避免哈希碰撞，并保留所有认证令牌。
    const identityKey =
      candidate.tvgId && idUrls.get(candidate.tvgId)?.size === 1
        ? `id:${candidate.tvgId}`
        : `url:${candidate.streamUrl}`;
    if (identities.has(identityKey)) addIssue(candidate.line, "duplicate");
    else {
      identities.add(identityKey);
      channels.push({
        identityKey,
        ...(format === "txt" && { fromTxt: true }),
        name: candidate.name,
        groupName: candidate.groupName,
        tvgId: candidate.tvgId,
        logoUrl: candidate.logoUrl,
        countries: candidate.countries,
        languages: candidate.languages,
        streamUrl: candidate.streamUrl,
        qualityLabel: candidate.qualityLabel,
        qualityRank: candidate.qualityRank,
        sortIndex: channels.length,
      });
      if (candidate.streamUrl.startsWith("http:")) stats.http += 1;
    }
    if (index > 0 && index % M3U_LIMITS.yieldEveryLines === 0) {
      await yieldControl();
      checkCancelled();
    }
  }
  checkCancelled();
  if (channels.length === 0)
    throw new M3UParseError("no_channels", privateNetworkBlocked);
  stats.valid = channels.length;
  const preview: ImportPreview = { channels, stats, issues, issueCounts };
  if (privateNetworkBlocked) preview.privateNetworkBlocked = true;
  return preview;
}

/** 首次导入可预览公网频道，替换节目单时不能把受限线路当成来源已删除的线路。 */
export function requireRefreshPreview(preview: ImportPreview): ImportPreview {
  if (preview.privateNetworkBlocked)
    throw new UrlValidationError("unsafe_url", true);
  return preview;
}
