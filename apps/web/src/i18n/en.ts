export const EN_MESSAGES: Record<string, string> = {
  '清空所有最近播放记录？': 'Clear all recent playback history?',
  '停止检测': 'Stop check',
  '抽检前 {count} 个地址': 'Check first {count} addresses',
  '正在读取文件…': 'Reading file…',
  '选择替换文件': 'Choose a replacement file',
  '节目单文件超过 8 MiB。': 'The playlist exceeds 8 MiB.',
  '节目单内容为空。': 'The playlist is empty.',
  '单份节目单最多支持 {limit} 条。': 'A playlist can contain up to {limit} entries.',
  '检测到单个频道的 HLS 播放清单，不能直接作为频道列表导入。': 'This HLS manifest plays a single channel. Import a channel playlist instead.',
  '未解析到有效的 HTTP/HTTPS 频道条目。请检查格式与地址是否合法。': 'No valid HTTP/HTTPS channels were found. Check the playlist format and stream URLs.',
  '节目单解析失败': 'Could not parse the playlist.',
  '未收到有效响应体。': 'The server returned an empty response.',
  '目标域名未解析至允许的公网地址。': 'The hostname did not resolve to an allowed public address.',
  '重定向目标地址不符合公网 HTTP / HTTPS 安全规则。': 'The redirect target must be a public HTTP/HTTPS URL.',
  '获取远程节目单超时，请检查链接是否可访问。': 'The playlist request timed out. Check that the URL is reachable.',
  '无法连接到目标服务器，请检查网络或节目单地址。': 'Could not connect to the server. Check your connection and the playlist URL.',
  '请求过于频繁，请稍后重试。': 'Too many requests. Try again later.',
  '远程服务器返回状态码 {status}。': 'The remote server returned HTTP {status}.',
  '获取节目单失败（HTTP {status}）。': 'Could not fetch the playlist (HTTP {status}).',
  '读取文件失败': 'Could not read the file.',
  '相同地址或已识别的 tvg-id 会合并。同一来源内，名称、分组和标注属性相符的线路也可能合并。': 'Routes with the same URL or a recognized tvg-id are merged. Within one source, matching names, groups and attributes can also identify a channel.',
  '显示前 120 个匹配频道，可搜索全部 {count} 个频道。': 'Showing the first 120 matches. Search across all {count} channels.',
  '来源已更改或删除，请重新打开编辑页。': 'This source was changed or deleted. Reopen the editor.',
  '在频道列表中选择要播放的频道。': 'Select a channel from the list to play it.',
  '节目来源均已停用': 'All playlist sources are disabled',
  '在设置中启用节目来源即可查看频道。': 'Enable a source in Settings to see its channels.',
  '用备份中的 {sources} 个来源、{channels} 个频道替换当前资料并清空最近播放？': 'Replace local data with {sources} sources and {channels} channels from this backup and clear playback history?',
  '已取消恢复': 'Restore canceled.',
  '备份导出失败，请重试。': 'Could not export the backup. Try again.',
  '清除失败，请检查浏览器存储后重试。': 'Could not clear local data. Check browser storage and try again.',
  '未能读取本机资料，请检查浏览器存储后重试。': 'Could not read local data. Check browser storage and try again.',
  '重试': 'Retry',
  '播放进度': 'Playback position',
  '联网许可已撤回，已取消获取节目单。': 'Network permission was revoked. Playlist download canceled.',
  // Brand & Navigation
  '静看 TV': 'Jingkan TV',
  '频道': 'Channels',
  '收藏': 'Favorites',
  '最近': 'Recent',
  '设置': 'Settings',
  '静态预览仅播放浏览器可直连的 HTTPS 线路。': 'The static preview plays HTTPS streams accessible directly by your browser.',
  '预览并确认导入后，点选频道即可播放。': 'Preview and confirm the import, then select a channel to play.',
  '你的频道，你来做主': 'Your channels, your choice',
  '使用节目单链接、文件或粘贴内容。': 'Use a playlist link, import a file, or paste its contents.',
  '导入文件或粘贴节目单内容。': 'Import a file or paste your playlist.',
  '导入节目单': 'Import Playlist',
  '添加节目单链接': 'Add Playlist URL',
  '从文件导入': 'Import from File',

  // Onboarding
  '安静看电视，不打扰，不内置源': 'Watch quietly. Local-first, zero built-in sources.',
  '应用不内置节目来源。请自行添加可信且有权使用的 M3U 或 TXT 节目单，所有数据仅保存在本机，无需注册账号。':
    'No playlist sources are built in. Add trusted M3U or TXT playlists you have rights to use. All data stays locally on this device without an account.',
  '快速使用': 'Quick Start',
  '选择添加远程节目单链接，或导入本地 M3U / TXT 文件。':
    'Add a remote playlist URL or import a local M3U / TXT file.',
  '导入本地 M3U / TXT 文件，或直接粘贴节目单内容。':
    'Import an M3U or TXT file, or paste the playlist text.',
  '静态预览仅播放浏览器可直连的 HTTPS 线路。「直接粘贴」里可以填入公开测试节目单。':
    'This preview plays HTTPS streams your browser can reach directly. Open Paste Text to load a public test playlist.',
  '点击「预览」确认编码、频道数量与多线路合并结果后保存。':
    'Preview detected encoding, channel count, and merged routes before saving.',
  '按名称搜索或按来源、分组、地区与语言筛选，点击即可播放。':
    'Search by name or filter by source, group, region, and language to start watching.',
  '多线路频道可在播放器中点击「线路」手动切换，故障时自动尝试下一线路。':
    'Switch routes anytime from the player Routes drawer; automatic failover tries the next route on error.',
  '支持的节目单格式': 'Supported Formats',
  '单份节目单上限 8 MiB、20,000 条。仅接受公网 HTTP/HTTPS 地址，不接受含账号密码、本机或局域网地址。':
    'Up to 8 MiB and 20,000 entries per playlist. Only public HTTP/HTTPS URLs are accepted; credentials, localhost, and private LAN hosts are rejected.',

  // Channel Browser & Filters
  '搜索频道名称或分组…': 'Search channels or groups…',
  '全部来源': 'All sources',
  '全部分组': 'All groups',
  '全部地区': 'All regions',
  '全部语言': 'All languages',
  '重置筛选': 'Reset filters',
  '未找到匹配的频道': 'No matching channels',
  '请尝试调整搜索词或清除部分筛选条件。': 'Try another keyword or clear active filters.',
  '还没有收藏频道': 'No favorite channels yet',
  '在频道列表或播放器中点击星标即可收藏常看频道。':
    'Tap the star icon in the channel list or player to save channels here.',
  '暂无最近播放记录': 'No recent playback',
  '播放过的频道会按时间保存在这里（最多保留 100 条）。':
    'Channels you watch appear here (up to 100 entries kept locally).',
  '清空记录': 'Clear History',
  '移除': 'Remove',
  '取消收藏': 'Unfavorite',
  '收藏频道': 'Favorite',
  '正在播放': 'Playing',
  '共 {count} 个频道': '{count} {count, plural, one {channel} other {channels}}',
  '{count} 条线路': '{count} {count, plural, one {route} other {routes}}',

  // Player
  '选择频道开始播放': 'Select a channel to start watching',
  '从左侧或下方频道列表中点击任意频道即可播放。':
    'Pick any channel from the list to start playback.',
  '线路': 'Routes',
  '选择播放线路': 'Select Route',
  '纯音频': 'Audio Only',
  '视频画面': 'Video Mode',
  '浮窗播放': 'Mini Player',
  '展开播放器': 'Expand Player',
  '画中画': 'Picture-in-Picture',
  '全屏': 'Fullscreen',
  '退出全屏': 'Exit Fullscreen',
  '全屏频道列表': 'Channel Drawer',
  '直播': 'Live',
  '播放': 'Play',
  '暂停': 'Pause',
  '静音': 'Mute',
  '取消静音': 'Unmute',
  '音量': 'Volume',
  '亮度': 'Brightness',
  '关闭播放器': 'Close Player',
  '纯音频模式运行中': 'Audio-only mode active',
  '视频画面已关闭以降低功耗，可随时恢复画面。':
    'Video surface is hidden to save power. Switch back anytime.',
  '恢复画面': 'Restore Video',
  '当前线路连接失败，正在自动尝试线路 {next} / {total}…':
    'Route failed. Trying route {next} of {total}…',
  '流媒体暂不可达或受跨域限制': 'Stream unreachable or blocked by CORS',
  '可点击下方「线路」切换其他可用线路，或在「设置」中检测地址可用性。':
    'Switch to another route below or run an availability check in Settings.',
  '静态预览仅播放浏览器可直连的 HTTPS 线路。可尝试切换线路。':
    'This preview plays HTTPS streams your browser can reach directly. Try switching routes.',
  '重试当前线路': 'Retry Route',
  '切换下一线路': 'Try Next Route',
  '未命名线路': 'Unnamed route',
  '默认线路': 'Default route',
  '左侧上下拖动调亮度 · 右侧调音量': 'Drag left for brightness · right for volume',
  '更多操作': 'More Options',
  '筛选': 'Filters',
  '收起列表': 'Hide List',
  '展开列表': 'Show List',
  '频道列表': 'Channel List',
  '已收藏': 'Favorited',
  '双击全屏': 'Double-tap for fullscreen',
  '双击退出全屏': 'Double-tap to exit fullscreen',
  '双击画面或点击右上角退出全屏': 'Double-tap or tap top-right to exit fullscreen',
  '点击开启声音': 'Tap to unmute',
  '已静音': 'Muted',
  '已开启声音': 'Unmuted',
  '加载中...': 'Loading...',

  // Import Modal
  '添加或导入节目单': 'Import Playlist',
  '编辑节目来源': 'Edit Source',
  '远程链接': 'Remote URL',
  '本地文件': 'Local File',
  '直接粘贴': 'Paste Text',
  '来源名称': 'Source Name',
  '例如：家庭高清源': 'e.g. Home IPTV',
  '节目单地址 (HTTP / HTTPS)': 'Playlist URL (HTTP / HTTPS)',
  '选择 M3U / TXT 文件': 'Choose M3U / TXT File',
  '支持 .m3u、.m3u8、.txt，自动识别 UTF-8 / GBK 编码，最大 8 MiB':
    'Supports .m3u, .m3u8, .txt with UTF-8 / GBK auto-detection (max 8 MiB)',
  '粘贴 M3U 或 TXT 节目单内容': 'Paste M3U or TXT playlist content',
  '填入 M3U 格式示例': 'Insert M3U Sample',
  '填入 TXT 格式示例': 'Insert TXT Sample',
  '导入时自动补全语言（基于 iptv-org 公开规则）':
    'Auto-complete language on import (iptv-org metadata rules)',
  '预览': 'Preview',
  '正在获取并解析…': 'Fetching & parsing…',
  '取消': 'Cancel',
  '返回修改': 'Back',
  '确认导入': 'Confirm Import',
  '保存更改': 'Save Changes',
  '导入预览': 'Import Preview',
  '格式': 'Format',
  '编码': 'Encoding',
  '合并后 {count} 个频道': '{count} {count, plural, one {channel} other {channels}} after merging',
  '{count} 个分组': '{count} {count, plural, one {group} other {groups}}',
  '已跳过 {count} 条不合法或受限的本机/局域网地址':
    'Skipped {count} invalid or restricted {count, plural, one {URL} other {URLs}} (local or private network)',
  '已忽略 {count} 行无法识别的内容': 'Ignored {count} unrecognized {count, plural, one {line} other {lines}}',
  '原始条目': 'Raw Entries',
  '请输入节目单链接': 'Please enter a playlist URL.',
  '请选择本地文件或粘贴节目单内容': 'Please choose a local file or paste playlist content.',
  '仅支持公网 HTTP / HTTPS 地址，不接受含用户名密码、本机或局域网地址。':
    'Only public HTTP / HTTPS URLs are allowed. Credentials, localhost, and private LAN hosts are rejected.',
  '多线路合并规则：仅按 tvg-id 或完全相同的地址合并，不会仅凭同名合并。':
    'Multi-route merge: merges only by tvg-id or identical URL, never by channel name alone.',

  // Network Auth Modal
  '需要应用内联网授权': 'In-App Network Authorization Required',
  '静看 TV 默认不主动发起外部网络请求。执行远程拉取、地址检测或外部台标加载前，需要你的明确授权。':
    'Jingkan TV avoids unsolicited external requests. Please grant permission before fetching remote playlists, probing URLs, or loading external assets.',
  '目标服务器可能会收到你的 IP 地址及常规请求头信息。你可随时在「设置」中撤回授权。':
    'Remote servers may receive your IP address and standard request headers. You can revoke this anytime in Settings.',
  '暂不授权': 'Not Now',
  '同意并继续': 'Allow & Continue',

  // Sources Management
  '节目来源管理': 'Playlist Sources',
  '暂无节目来源': 'No playlist sources yet',
  '已启用': 'Enabled',
  '已停用': 'Disabled',
  '停用': 'Disable',
  '启用': 'Enable',
  '编辑': 'Edit',
  '删除': 'Delete',
  '检测可用性': 'Check Availability',
  '检测中…': 'Checking…',
  '检测未完成，请重试。': 'Could not finish the check. Try again.',
  '可用': 'Reachable',
  '不可达': 'Unreachable',
  '平均延迟': 'Avg latency',
  '更新于': 'Updated',
  '确认删除来源「{name}」？将同时移除该来源下的频道与线路。':
    'Delete source "{name}"? Channels and routes from this source will be removed.',
  '确认删除': 'Confirm Delete',

  // Settings & Privacy & Backup
  '通用与界面': 'General & Appearance',
  '界面语言': 'Interface Language',
  '跟随系统': 'Follow System',
  '简体中文': '简体中文',
  'English': 'English',
  '切换界面语言不会中断当前播放，也不会修改频道名称、来源名称或自定义分组。':
    'Switching UI language never remounts the player or alters channel names, source names, or custom groups.',
  '外观主题': 'Theme',
  '深色': 'Dark',
  '浅色': 'Light',
  '联网与隐私授权': 'Network & Privacy Permissions',
  '节目来源联网授权': 'Playlist & Stream Network Access',
  '允许拉取远程节目单链接、检测地址可用性等联网操作。':
    'Allow fetching remote playlist URLs and running stream availability checks.',
  '显示频道台标': 'Show Channel Logos',
  '默认关闭。开启后将向台标所在外部服务器发起图片请求。':
    'Off by default. Enabling loads logo images from external servers.',
  '自动补全语言 (iptv-org)': 'Auto-complete Language (iptv-org)',
  '导入时根据频道标识与公开数据库补全地区与语言字段。':
    'Enrich missing region and language metadata using iptv-org rules during import.',
  '本地地区识别': 'Local Region Detection',
  '仅参考系统语言与时区，不进行 IP 查询或 GPS 定位。':
    'Derived strictly from browser locale and time zone—no IP lookup or GPS.',
  '播放偏好': 'Playback Preferences',
  '默认纯音频模式': 'Default Audio-Only Mode',
  '以省电纯音频方式播放频道，不渲染视频画面。':
    'Play streams in low-power audio-only mode without video rendering.',
  '后台播放': 'Background Playback',
  '切换至其他页面或应用内浮窗时保持音频继续播放。':
    'Keep playback running when browsing other tabs or minimized.',
  '线路故障自动切换': 'Auto-Failover Between Routes',
  '连接超时或发生媒体错误时自动尝试当前频道的其他线路。':
    'Automatically try other routes on timeout or fatal playback error.',
  '故障切换超时': 'Failover Timeout',
  '{sec} 秒': '{sec}s',
  '本地备份与数据': 'Local Backup & Data',
  '导出 JSON 备份': 'Export JSON Backup',
  '恢复 JSON 备份': 'Restore JSON Backup',
  '清除所有数据': 'Clear All Data',
  '备份包含来源、频道、收藏及播放偏好，不包含最近播放、界面语言和联网/台标授权。恢复备份会替换当前资料并重置相关许可。':
    'Backups include sources, channels, favorites, and playback preferences. Recent history, UI language, and network/logo permissions are excluded and reset on restore.',
  '备份文件未加密，可能包含完整来源地址与令牌，请妥善保存。':
    'Backup files are unencrypted and may contain full URLs and tokens. Store them safely.',
  '已导出备份文件': 'Backup exported',
  '已恢复备份：{sources} 个来源，{channels} 个频道，{favorites} 个收藏。权限与界面语言已重置。':
    'Backup restored: {sources} sources, {channels} channels, {favorites} favorites. Permissions and UI language reset.',
  '备份文件格式无效或已损坏。': 'Backup file is invalid or corrupted.',
  '浏览器存储空间不足或无法写入，请释放空间后重试。':
    'Browser storage is full or unavailable. Free up space and try again.',
  '确认清除所有本地数据？将移除来源、频道、收藏、最近播放并重置偏好设置（不会影响已导出的文件）。':
    'Clear all local data? Sources, channels, favorites, recent history, and preferences will be reset.',
  '已清除所有本地数据': 'All local data cleared',
};

export const CATEGORY_EN_MAP: Record<string, string> = {
  '综合': 'General',
  '央视': 'CCTV',
  '卫视': 'Satellite',
  '影视': 'Movies & Drama',
  '体育': 'Sports',
  '新闻': 'News',
  '少儿': 'Kids',
  '纪录片': 'Documentary',
  '音乐': 'Music',
  '国际': 'International',
  '未分组': 'Ungrouped',
};

export const QUALITY_EN_MAP: Record<string, string> = {
  '超清': 'UHD',
  '蓝光': 'Blu-ray',
  '高清': 'HD',
  '标清': 'SD',
  '流畅': 'Low',
};

export const COUNTRY_NAMES_ZH: Record<string, string> = {
  CN: '中国大陆',
  HK: '中国香港',
  TW: '中国台湾',
  MO: '中国澳门',
  US: '美国',
  GB: '英国',
  UK: '英国',
  JP: '日本',
  KR: '韩国',
  SG: '新加坡',
  FR: '法国',
  DE: '德国',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  ES: '西班牙',
  IT: '意大利',
};

export const COUNTRY_NAMES_EN: Record<string, string> = {
  CN: 'China',
  HK: 'Hong Kong',
  TW: 'Taiwan',
  MO: 'Macao',
  US: 'United States',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  JP: 'Japan',
  KR: 'South Korea',
  SG: 'Singapore',
  FR: 'France',
  DE: 'Germany',
  CA: 'Canada',
  AU: 'Australia',
  RU: 'Russia',
  ES: 'Spain',
  IT: 'Italy',
};

export const LANGUAGE_NAMES_ZH: Record<string, string> = {
  zh: '中文',
  en: '英语',
  ja: '日语',
  ko: '韩语',
  fr: '法语',
  de: '德语',
  es: '西班牙语',
  ru: '俄语',
  ar: '阿拉伯语',
  it: '意大利语',
  yue: '粤语',
};

export const LANGUAGE_NAMES_EN: Record<string, string> = {
  zh: 'Chinese',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  ru: 'Russian',
  ar: 'Arabic',
  it: 'Italian',
  yue: 'Cantonese',
};
