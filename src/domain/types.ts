import type { MessageKey } from "../i18n/zhHans";
/** UTC 时间戳使用 Unix 毫秒。URL 和文件内容属于私密数据。 */
export type SourceKind = "url" | "file";

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  /** 停用的来源仍保存在本地，但不会提供可播放频道。 */
  enabled: boolean;
  /** 远程 URL 或原始文件名，不保存可公开访问的文件副本。 */
  location: string;
  createdAt: number;
  lastSuccessAt: number;
  lastErrorCategory: string | null;
  revision: number;
  /** 逻辑频道数量，与频道列表的显示方式一致。 */
  channelCount: number;
  /** 此来源已勾选展示的逻辑频道数；不受来源启停影响。 */
  visibleChannelCount?: number;
  /** 去重后的播放地址数量；频道包含多条线路时可大于 channelCount。 */
  addressCount: number;
  favoriteCount: number;
  /** 此来源不同播放地址的已保存可用性状态，来自手动检测、自动检测及实际播放；未检测地址不计入可达或不可达任一项。 */
  reachableCount: number;
  unreachableCount: number;
  lastCheckedAt: number | null;
}

export interface ParsedChannel {
  identityKey: string;
  /** TXT 的每条线路保留 URL 身份，同来源、同分类的同名频道共用分组。 */
  fromTxt?: boolean;
  /** 稳定的逻辑频道分组，由仓库层填充。 */
  groupKey?: string;
  name: string;
  groupName: string;
  tvgId: string | null;
  logoUrl: string | null;
  /** 只使用节目单显式元数据；缺少元数据时保持未标注。 */
  countries?: string[];
  languages?: string[];
  streamUrl: string;
  /** 只使用节目单显式清晰度，绝不根据显示名称推断。 */
  qualityLabel?: string | null;
  qualityRank?: number | null;
  sortIndex: number;
}

export interface Channel extends ParsedChannel {
  id: string;
  sourceId: string;
  sourceName: string;
  /** 来源内逻辑频道的展示选择，与节目单 active 状态分开保存。 */
  visible: boolean;
  /** 来源开关；active 还会同时考虑频道状态与展示选择。 */
  sourceEnabled: boolean;
  removedFromPlaylist?: boolean;
  active: boolean;
  lastSeenRevision: number;
  favorite: boolean;
  lastPlayedAt: number | null;
  /** 上一次出画或播放进度确实推进的时间，只用于线路排序。 */
  lastPlayableAt?: number | null;
  lastPlaybackFailureAt?: number | null;
  responseMs?: number | null;
  responseMeasuredAt?: number | null;
  /** 手动可用性检测：地址曾响应，不代表能够播放。 */
  checkStatus: "ok" | "unreachable" | null;
  checkedAt: number | null;
  /** 旧版不可达记录缺少失败证据，不应自动当作明确失败。 */
  checkFailureKind?: "definite" | "unknown" | null;
  /** 逻辑频道的全部有效线路共同失败的短期窗口；只读投影，不持久化。 */
  groupUnavailable?: { observedAt: number; expiresAt: number } | null;
}

/** 用于构建电视分类的有效线路元数据。 */
export interface ChannelCatalogMetadata extends Pick<
  Channel,
  "sourceId" | "name" | "groupName" | "tvgId"
> {
  groupKey: string;
  countries: string[];
  languages: string[];
}

export type ImportIssueReason =
  | "dangling_extinf"
  | "missing_extinf"
  | "invalid_extinf"
  | "invalid_url"
  | "unsafe_url"
  | "unsupported_protocol"
  | "relative_without_base"
  | "duplicate";

export const IMPORT_ISSUE_LABELS: Record<ImportIssueReason, MessageKey> = {
  dangling_extinf: "playlist.parse.missingUrl",
  missing_extinf: "playlist.parse.missingMetadata",
  invalid_extinf: "playlist.parse.invalidMetadata",
  invalid_url: "playlist.parse.invalidUrl",
  unsafe_url: "playlist.parse.unsafeUrl",
  unsupported_protocol: "playlist.parse.unsupportedUrl",
  relative_without_base: "playlist.parse.relativeUrl",
  duplicate: "playlist.parse.duplicateRoute",
};

export interface ImportIssue {
  line: number;
  reason: ImportIssueReason;
}

export interface ImportPreview {
  channels: ParsedChannel[];
  /** 至少一条有效线路因局域网权限被跳过，不能用此预览覆盖已有节目单。 */
  privateNetworkBlocked?: true;
  stats: {
    valid: number;
    duplicates: number;
    ignored: number;
    total: number;
    http: number;
    bytes: number;
    lines: number;
  };
  /** 有长度上限且已脱敏的诊断信息，绝不包含完整 URL 或 M3U 原文。 */
  issues: ImportIssue[];
  issueCounts: Partial<Record<ImportIssueReason, number>>;
}

export interface ImportSourceInput {
  enabled?: boolean;
  name: string;
  kind: SourceKind;
  location: string;
  preview: ImportPreview;
  /** 文件来源必须提供；仅存放在私有 SQLite 中。 */
  content?: string;
}

export interface ChannelQuery {
  sourceId?: string;
  groupName?: string;
  /** undefined 表示全部；空字符串选择未标注的频道。 */
  country?: string;
  language?: string;
  search?: string;
  mode?: "all" | "favorites" | "recent";
  includeInactive?: boolean;
  /** 只读预览可以包含停用来源，但默认仍排除该来源的失效行。 */
  includeDisabled?: boolean;
  /** 管理与手动来源检测可读取隐藏频道；观看查询默认排除。 */
  includeHidden?: boolean;
  /** 内部维护操作可能需要读取每一个真实播放地址。 */
  includeVariants?: boolean;
  /** 电视端在原始组之上独立投影名称、收藏与线路。 */
  rawGroups?: boolean;
  /** 渐进展示所用的分页参数；各行保持查询定义的稳定顺序。 */
  limit?: number;
  offset?: number;
}

export interface RefreshToken {
  sourceId: string;
  revision: number;
  generation: number;
}
