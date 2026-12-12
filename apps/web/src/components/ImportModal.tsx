import { ModalSurface } from './ModalSurface';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Link2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ParsedPlaylistPreview,
  PlaylistSource,
  ResolvedLocale,
} from '../types';
import type { ImportCommitPayload } from '../hooks/useAppLibrary';
import {
  MAX_PLAYLIST_BYTES,
  PlaylistParseError,
  decodePlaylistBytes,
  parsePlaylistText,
} from '../domain/playlistParser';
import { validateExternalHttpUrl } from '../domain/urlValidation';
import {
  SAMPLE_M3U_CONTENT,
  SAMPLE_M3U_NAME,
  SAMPLE_TXT_CONTENT,
  SAMPLE_TXT_NAME,
} from '../domain/samplePlaylists';
import { formatNumber, t, translateCategory } from '../i18n/core';
import { playlistFetchMessage, playlistParseMessage, type PlaylistErrorMessage } from '../i18n/playlistErrors';
import { formatByteSize } from '../lib/formatters';
import { IS_STATIC_PREVIEW } from '../previewMode';

export type ImportMode = 'url' | 'file' | 'paste';

interface ImportModalProps {
  initialMode: ImportMode;
  editingSource?: PlaylistSource | null;
  locale: ResolvedLocale;
  allowPlaylistNetwork: boolean;
  defaultAutoCompleteLanguage: boolean;
  onRequestNetworkAuth: (onAuthorized: () => void) => void;
  onConfirmImport: (payload: ImportCommitPayload) => 'saved' | 'stale' | 'failed';
  onClose: () => void;
}

export function ImportModal({
  initialMode,
  editingSource,
  locale,
  allowPlaylistNetwork,
  defaultAutoCompleteLanguage,
  onRequestNetworkAuth,
  onConfirmImport,
  onClose,
}: ImportModalProps) {
  const [mode, setMode] = useState<ImportMode>(editingSource && IS_STATIC_PREVIEW && initialMode === 'url' ? 'file' : initialMode);
  const [sourceName, setSourceName] = useState(editingSource?.name ?? '');
  const [urlInput, setUrlInput] = useState(editingSource?.url ?? '');
  const [pasteText, setPasteText] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [fileDecodedText, setFileDecodedText] = useState('');
  const [fileEncoding, setFileEncoding] = useState<'UTF-8' | 'GBK'>('UTF-8');
  const [fileByteLength, setFileByteLength] = useState(0);
  const [autoCompleteLanguage, setAutoCompleteLanguage] = useState(defaultAutoCompleteLanguage);

  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<PlaylistErrorMessage | null>(null);
  const [preparedImport, setPreparedImport] = useState<ImportCommitPayload | null>(null);
  const preview = preparedImport?.preview;
  const [previewSearch, setPreviewSearch] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileSequence = useRef(0);
  const [readingFile, setReadingFile] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    fileSequence.current++;
    previewRequest.current?.abort();
    previewRequest.current = null;
  }, []);

  useEffect(() => {
    if (!allowPlaylistNetwork && previewRequest.current) {
      previewRequest.current.abort();
      setErrorMsg({ key: '联网许可已撤回，已取消获取节目单。' });
    }
  }, [allowPlaylistNetwork]);

  const handleFileChange = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;

    const sequence = ++fileSequence.current;
    setFileDecodedText('');
    setSelectedFileName('');
    setReadingFile(true);
    try {
      if (file.size > MAX_PLAYLIST_BYTES) {
        setErrorMsg(playlistParseMessage('TOO_LARGE'));
        return;
      }
      const buffer = await file.arrayBuffer();
      if (sequence !== fileSequence.current) return;
      const bytes = new Uint8Array(buffer);
      const decoded = decodePlaylistBytes(bytes);
      setSelectedFileName(file.name);
      setFileDecodedText(decoded.text);
      setFileEncoding(decoded.encoding);
      setFileByteLength(bytes.byteLength);
    } catch (err) {
      if (sequence === fileSequence.current) {
        setErrorMsg(err instanceof PlaylistParseError ? playlistParseMessage(err.code) : { key: '读取文件失败' });
      }
    } finally {
      if (sequence === fileSequence.current) setReadingFile(false);
    }
  };

  const showPreview = (
    parsed: ParsedPlaylistPreview,
    details: Omit<ImportCommitPayload, 'editingSourceId' | 'preview'>
  ) => {
    setPreparedImport({ ...details, editingSourceId: editingSource?.id, expectedUpdatedAt: editingSource?.updatedAt, preview: parsed });
    setPreviewSearch('');
    setStep('preview');
  };

  const executeRemotePreview = async (url: string) => {
    if (previewRequest.current) return;
    const request = new AbortController();
    previewRequest.current = request;
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/fetch-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: request.signal,
      });
      const data = await resp.json().catch(() => null);
      if (request.signal.aborted) return;
      if (!resp.ok || !data?.ok) {
        setErrorMsg(playlistFetchMessage(data?.error, data?.status, resp.status));
        return;
      }

      const parsed = parsePlaylistText(data.text, {
        encoding: data.encoding,
        byteLength: data.byteLength,
        autoCompleteLanguage,
        baseUrl: typeof data.finalUrl === 'string' ? data.finalUrl : url,
      });

      const parsedUrl = new URL(url);
      const lastSegment = parsedUrl.pathname.split('/').filter(Boolean).pop();
      const name = sourceName.trim() || (lastSegment?.replace(/\.(m3u8?|txt)$/i, '') || parsedUrl.hostname);
      showPreview(parsed, { name, kind: 'url', url });
    } catch (err) {
      if (request.signal.aborted) return;
      if (err instanceof PlaylistParseError) {
        setErrorMsg(playlistParseMessage(err.code));
      } else {
        setErrorMsg({ key: '无法连接到目标服务器，请检查网络或节目单地址。' });
      }
    } finally {
      if (previewRequest.current === request) {
        previewRequest.current = null;
        setLoading(false);
      }
    }
  };

  const handlePreviewClick = async () => {
    setErrorMsg(null);

    if (mode === 'url') {
      const trimmedUrl = urlInput.trim();
      if (!trimmedUrl) {
        setErrorMsg({ key: '请输入节目单链接' });
        return;
      }
      const urlCheck = validateExternalHttpUrl(trimmedUrl);
      const url = urlCheck.normalizedUrl;
      if (!urlCheck.valid || !url) {
        setErrorMsg({ key: '仅支持公网 HTTP / HTTPS 地址，不接受含用户名密码、本机或局域网地址。' });
        return;
      }

      if (!allowPlaylistNetwork) {
        onRequestNetworkAuth(() => {
          void executeRemotePreview(url);
        });
        return;
      }

      await executeRemotePreview(url);
      return;
    }

    // Local file or pasted text
    const textToParse = mode === 'file' ? fileDecodedText : pasteText;
    if (!textToParse.trim()) {
      setErrorMsg({ key: '请选择本地文件或粘贴节目单内容' });
      return;
    }

    try {
      const parsed = parsePlaylistText(textToParse, {
        encoding: mode === 'file' ? fileEncoding : 'UTF-8',
        byteLength:
          mode === 'file'
            ? fileByteLength
            : new TextEncoder().encode(textToParse).byteLength,
        autoCompleteLanguage,
      });

      const name = sourceName.trim() || (
        mode === 'file' && selectedFileName
          ? selectedFileName.replace(/\.(m3u8?|txt)$/i, '')
          : locale === 'en' ? 'Local Playlist' : '本地节目单'
      );
      const fileName = mode === 'file' ? selectedFileName || 'playlist.m3u' : `pasted.${parsed.format}`;
      showPreview(parsed, { name, kind: 'file', fileName });
    } catch (err) {
      setErrorMsg(err instanceof PlaylistParseError ? playlistParseMessage(err.code) : { key: '节目单解析失败' });
    }
  };

  const handleConfirm = () => {
    if (!preparedImport) return;
    const result = onConfirmImport(preparedImport);
    if (result !== 'saved') {
      setErrorMsg({ key: result === 'stale' ? '来源已更改或删除，请重新打开编辑页。' : '浏览器存储空间不足或无法写入，请释放空间后重试。' });
      return;
    }
    onClose();
  };

  const filteredPreviewChannels = preview
    ? preview.channels.filter((ch) => {
        if (!previewSearch.trim()) return true;
        const q = previewSearch.trim().toLowerCase();
        return (
          ch.name.toLowerCase().includes(q) ||
          ch.group.toLowerCase().includes(q) ||
          (ch.tvgId?.toLowerCase().includes(q) ?? false)
        );
      })
    : [];

  return (
    <ModalSurface
      titleId="import-modal-title"
      onDismiss={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/8">
          <h2
            id="import-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {step === 'preview'
              ? t(locale, '导入预览')
              : editingSource
                ? t(locale, '编辑节目来源')
                : t(locale, '添加或导入节目单')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, '取消')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t(locale, errorMsg.key, errorMsg.params)}</span>
            </div>
          )}
          {step === 'input' ? (
            <fieldset disabled={loading} className="min-w-0 space-y-5">
              {/* Segmented mode selector */}
              <div
                className={`grid ${IS_STATIC_PREVIEW ? 'grid-cols-2' : 'grid-cols-3'} gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05]`}
                role="tablist"
                aria-label={t(locale, '添加或导入节目单')}
              >
                {(
                  [
                    { id: 'url', label: t(locale, '远程链接'), icon: Link2 },
                    { id: 'file', label: t(locale, '本地文件'), icon: Upload },
                    { id: 'paste', label: t(locale, '直接粘贴'), icon: FileText },
                  ] as const
                ).filter((item) => !IS_STATIC_PREVIEW || item.id !== 'url').map((item) => {
                  const Icon = item.icon;
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (mode !== item.id && readingFile) {
                          fileSequence.current++;
                          setReadingFile(false);
                        }
                        setMode(item.id);
                        setErrorMsg(null);
                      }}
                      className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Source Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="source-name-input"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  {t(locale, '来源名称')}
                </label>
                <input
                  id="source-name-input"
                  type="text"
                  value={sourceName}
                  onChange={(e) => setSourceName(e.target.value)}
                  placeholder={t(locale, '例如：家庭高清源')}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0C1018] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]"
                />
              </div>

              {/* Mode-specific input */}
              {mode === 'url' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="playlist-url-input"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    {t(locale, '节目单地址 (HTTP / HTTPS)')}
                  </label>
                  <input
                    id="playlist-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="https://example.com/playlist.m3u"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0C1018] border border-slate-200 dark:border-white/10 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t(
                      locale,
                      '单份节目单上限 8 MiB、20,000 条。仅接受公网 HTTP/HTTPS 地址，不接受含账号密码、本机或局域网地址。'
                    )}
                  </p>
                </div>
              )}

              {mode === 'file' && (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                    {t(locale, '选择 M3U / TXT 文件')}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".m3u,.m3u8,.txt,text/plain,audio/mpegurl,application/vnd.apple.mpegurl"
                    onChange={(e) => {
                      void handleFileChange(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                    className="hidden"
                    id="playlist-file-upload"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[120px] px-4 py-6 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#0C1018] hover:border-[#2E7D6B] dark:hover:border-[#4DB6A0] transition-colors flex flex-col items-center justify-center gap-2 text-center"
                  >
                    <Upload className="w-6 h-6 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      {readingFile ? t(locale, '正在读取文件…') : selectedFileName || t(locale, editingSource ? '选择替换文件' : '选择 M3U / TXT 文件')}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedFileName
                        ? `${fileEncoding} · ${formatByteSize(fileByteLength)}`
                        : t(
                            locale,
                            '支持 .m3u、.m3u8、.txt，自动识别 UTF-8 / GBK 编码，最大 8 MiB'
                          )}
                    </span>
                  </button>
                </div>
              )}

              {mode === 'paste' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="playlist-paste-input"
                      className="text-sm font-medium text-slate-700 dark:text-slate-300"
                    >
                      {t(locale, '粘贴 M3U 或 TXT 节目单内容')}
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText(SAMPLE_M3U_CONTENT);
                          setSourceName(SAMPLE_M3U_NAME);
                          setErrorMsg(null);
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-[#2E7D6B] dark:text-[#4DB6A0] hover:bg-[#2E7D6B]/10 transition-colors whitespace-nowrap"
                      >
                        {t(locale, '填入 M3U 格式示例')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText(SAMPLE_TXT_CONTENT);
                          setSourceName(SAMPLE_TXT_NAME);
                          setErrorMsg(null);
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
                      >
                        {t(locale, '填入 TXT 格式示例')}
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="playlist-paste-input"
                    rows={8}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder={`#EXTM3U\n#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="1080p" group-title="综合",示例频道\nhttps://example.com/live/demo-hd.m3u8`}
                    className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#0C1018] border border-slate-200 dark:border-white/10 text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]"
                  />
                </div>
              )}

              {/* Auto-complete language option */}
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCompleteLanguage}
                  onChange={(e) => setAutoCompleteLanguage(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-white/20 accent-[#2E7D6B]"
                />
                <span className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {t(locale, '导入时自动补全语言（基于 iptv-org 公开规则）')}
                </span>
              </label>

            </fieldset>
          ) : (
            preview && (
              <div className="space-y-4">
                {/* Summary metrics row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/8 px-3.5 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t(locale, '合并后频道')}
                    </div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatNumber(locale, preview.channels.length)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/8 px-3.5 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t(locale, '线路总数')}
                    </div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatNumber(locale, preview.totalRoutes)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/8 px-3.5 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t(locale, '分组数')}
                    </div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatNumber(locale, preview.groups.length)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/8 px-3.5 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t(locale, '格式')} / {t(locale, '编码')}
                    </div>
                    <div className="mt-1 text-base font-semibold font-mono uppercase text-slate-900 dark:text-slate-100">
                      {preview.format} · {preview.encoding}
                    </div>
                  </div>
                </div>

                {preview.warnings.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-3 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                    {preview.warnings.map((w, idx) => (
                      <p key={idx}>{w}</p>
                    ))}
                  </div>
                )}

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t(
                    locale,
                    '相同地址或已识别的 tvg-id 会合并。同一来源内，名称、分组和标注属性相符的线路也可能合并。'
                  )}
                </p>

                {/* Preview filter */}
                <input
                  type="search"
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  placeholder={t(locale, '搜索频道名称或分组…')}
                  aria-label={t(locale, '搜索频道名称或分组…')}
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0C1018] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]"
                />

                {filteredPreviewChannels.length > 120 && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {t(locale, '显示前 120 个匹配频道，可搜索全部 {count} 个频道。', { count: preview.channels.length })}
                  </p>
                )}
                {/* Preview channel list */}
                <div className="rounded-xl border border-slate-200 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/6 max-h-[260px] overflow-y-auto">
                  {filteredPreviewChannels.slice(0, 120).map((ch, idx) => (
                    <div
                      key={`${ch.identityKey}-${idx}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {ch.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                          <span>{translateCategory(locale, ch.group)}</span>
                          {ch.tvgId && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{ch.tvgId}</span>
                            </>
                          )}
                          {ch.language && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="uppercase font-mono">{ch.language}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {t(locale, '{count} 条线路', { count: ch.routes.length })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-200 dark:border-white/8 bg-slate-50/70 dark:bg-white/[0.02]">
          {step === 'input' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                {t(locale, '取消')}
              </button>
              <button
                type="button"
                onClick={() => void handlePreviewClick()}
                disabled={loading || (mode === 'file' && readingFile)}
                className="min-h-[42px] px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] disabled:opacity-60 transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{loading ? t(locale, '正在获取并解析…') : t(locale, '预览')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep('input');
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                {t(locale, '返回修改')}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="min-h-[42px] px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>
                  {editingSource ? t(locale, '保存更改') : t(locale, '确认导入')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </ModalSurface>
  );
}
