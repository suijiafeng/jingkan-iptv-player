/** 中文 IPTV 应用中常见的 TXT 频道目录（DIYP / TVBox 风格）：
 * 央视频道,#genre#
 * CCTV-1,http://example.com/cctv1.m3u8
 * CCTV-1,http://a.example.com/1.m3u8#http://b.example.com/1.m3u8
 * CCTV-2,http://example.com/cctv2.m3u8$线路一
 * “名称,#genre#”开始一个分组；频道行采用“名称,地址”。多个地址可用“#”连接，末尾的“$备注”用于给线路命名，不属于地址。 */
export type TxtLine =
  | { kind: "group"; name: string }
  | { kind: "channel"; name: string; urls: string[] }
  | { kind: "comment" }
  | { kind: "invalid" };

const GENRE_MARK = /^#genre#$/i;
/** 用于开始另一个绝对地址的“#”，而不是 URL 片段。 */
const ALTERNATIVE_SEPARATOR = /#,?(?=[a-z][a-z0-9+.-]*:\/\/)/i;

/** 部分 TXT 和 M3U 把多个完整地址放在一行。普通 URL 片段是地址的一部分。 */
export function splitPlaylistRoutes(value: string): string[] {
  return value.split(ALTERNATIVE_SEPARATOR).map((route) => {
    // 某些导出器在绝对地址前多写一个字段分隔符。
    const trimmed = route
      .trim()
      .replace(/^,\s*(?=[a-z][a-z0-9+.-]*:\/\/)/i, "");
    return trimmed.endsWith("#") && trimmed.indexOf("#") === trimmed.length - 1
      ? trimmed.slice(0, -1)
      : trimmed;
  });
}
const LINE_LABEL = /\$([^$#/?=&]+)$/u;
// 查询与片段本身可以合法包含 "$"。只剥离能识别的运营商或线路说明。
const SIGNED_URL_LABEL =
  /^(?:[\u3400-\u9fff]{0,8}(?:电信|联通|移动|广电)|线路|备用线路)[\dA-Za-z零一二三四五六七八九十 -]{0,12}$/u;
const TIMESTAMP =
  /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{8})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*[（(]北京时间[）)])?$/u;

export function isPlaylistUpdateTimestamp(
  group: string,
  name: string,
): boolean {
  return group === "更新时间" && TIMESTAMP.test(name);
}
/** 频道行：名称、逗号，以及后面的带协议地址。 */
const CHANNEL_LINE = /^[^#,\n][^,\n]*,\s*(?:,\s*)?[a-z][a-z0-9+.-]*:\/\//im;
const GENRE_LINE = /^[^,\n]+,\s*#genre#\s*$/im;

/** 文本更像 TXT 频道列表而不是 M3U 时返回 true。 */
export function looksLikeTxtPlaylist(text: string): boolean {
  return CHANNEL_LINE.test(text) || GENRE_LINE.test(text);
}

export function parseTxtLine(line: string): TxtLine {
  if (line.startsWith("#") || line.startsWith("//")) return { kind: "comment" };
  if (
    /^更新时间\s*[:：]/u.test(line) &&
    TIMESTAMP.test(line.replace(/^更新时间\s*[:：]\s*/u, ""))
  )
    return { kind: "comment" };
  const comma = line.indexOf(",");
  if (comma <= 0) return { kind: "invalid" };
  const name = line.slice(0, comma).trim();
  const rest = line.slice(comma + 1).trim();
  if (!name) return { kind: "invalid" };
  if (GENRE_MARK.test(rest)) return { kind: "group", name };
  const urls = splitPlaylistRoutes(rest)
    .map((trimmed) => {
      const label = LINE_LABEL.exec(trimmed);
      if (!label || (/[?#]/.test(trimmed) && !SIGNED_URL_LABEL.test(label[1])))
        return trimmed;
      return trimmed.slice(0, label.index);
    })
    .filter(Boolean);
  return urls.length ? { kind: "channel", name, urls } : { kind: "invalid" };
}
