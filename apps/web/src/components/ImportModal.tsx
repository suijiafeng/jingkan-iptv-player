import { ModalCloseButton, ModalSurface } from './ModalSurface';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Search,
  ClipboardList,
  FolderOpen,
  Link,
  Loader2,
  Settings,
  Upload,
} from 'lucide-react';
import type {
  ParsedPlaylistPreview,
  PlaylistSource,
  ResolvedLocale,
} from '../types';
import type { ImportCommitPayload } from '../hooks/useAppLibrary';
import {
  MAX_PLAYLIST_BYTES,
  MAX_PLAYLIST_ENTRIES,
  PlaylistParseError,
  decodePlaylistBytes,
  parsePlaylistText,
} from '../domain/playlistParser';
import { validateExternalHttpUrl } from '../domain/urlValidation';
import { isHttpOnlyChannel } from '../domain/streamProxy';
import {
  SAMPLE_M3U_CONTENT,
  SAMPLE_M3U_NAME,
  SAMPLE_TXT_CONTENT,
  SAMPLE_TXT_NAME,
} from '../domain/samplePlaylists';
import { formatNumber, t, translateCategory } from '../i18n/core';
import { playlistFetchMessage, playlistParseMessage, playlistUrlMessage, type PlaylistErrorMessage } from '../i18n/playlistErrors';
import { formatByteSize } from '../lib/formatters';
import { IS_STATIC_PREVIEW } from '../previewMode';

const importMethods = ([
  { mode: 'url', icon: Link, title: '链接' },
  { mode: 'file', icon: FolderOpen, title: '文件' },
  { mode: 'paste', icon: ClipboardList, title: '粘贴' },
] as const).filter((item) => !IS_STATIC_PREVIEW || item.mode !== 'url');

export type ImportMode = typeof importMethods[number]['mode'];

interface ImportModalProps {
  initialMode: ImportMode;
  editingSource?: PlaylistSource | null;
  locale: ResolvedLocale;
  allowPlaylistNetwork: boolean;
  allowPrivateNetworks: boolean;
  serverSupportsPrivateNetworks: boolean;
  defaultAutoCompleteLanguage: boolean;
  onRequestNetworkAuth: (onAuthorized: () => void) => void;
  onConfirmImport: (payload: ImportCommitPayload) => 'saved' | 'stale' | 'failed';
  onOpenSettings?: () => void;
  onClose: () => void;
}

export function ImportModal({
  initialMode,
  editingSource,
  locale,
  allowPlaylistNetwork,
  allowPrivateNetworks,
  serverSupportsPrivateNetworks,
  defaultAutoCompleteLanguage,
  onRequestNetworkAuth,
  onConfirmImport,
  onOpenSettings,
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
  const [draggingFile, setDraggingFile] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    fileSequence.current++;
    previewRequest.current?.abort();
    previewRequest.current = null;
  }, []);

  useEffect(() => {
    if (!allowPlaylistNetwork && previewRequest.current) {
      previewRequest.current.abort();
      setErrorMsg({ key: '已关闭联网，下载已取消' });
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
        body: JSON.stringify({ url, allowPrivateNetwork: allowPrivateNetworks }),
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
        allowPrivateNetwork: allowPrivateNetworks,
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
        setErrorMsg({ key: '连接失败，请检查网络和地址' });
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
      const urlCheck = validateExternalHttpUrl(urlInput, {
        allowPrivateNetwork: allowPrivateNetworks,
      });
      const url = urlCheck.normalizedUrl;
      if (!urlCheck.valid || !url) {
        if (
          urlCheck.reason === 'local_or_private_host' &&
          !IS_STATIC_PREVIEW &&
          serverSupportsPrivateNetworks &&
          !allowPrivateNetworks &&
          validateExternalHttpUrl(urlInput, { allowPrivateNetwork: true }).valid
        ) {
          setErrorMsg({ key: '本机或局域网地址默认关闭，可在「设置 → 联网与隐私」中开启' });
        } else {
          setErrorMsg(playlistUrlMessage(urlCheck.reason));
        }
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
      setErrorMsg(mode === 'file' && selectedFileName
        ? playlistParseMessage('EMPTY_CONTENT')
        : { key: mode === 'file' ? '先选择文件' : '先粘贴节目单' });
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
        allowPrivateNetwork: allowPrivateNetworks,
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
      setErrorMsg({ key: result === 'stale' ? '来源已更改或删除，请返回设置查看' : '保存失败，请检查浏览器存储空间和权限' });
      return;
    }
    onClose();
  };

  const limits = t(locale, '最多 {size} MiB · {count} 条', {
    size: MAX_PLAYLIST_BYTES / (1024 * 1024),
    count: formatNumber(locale, MAX_PLAYLIST_ENTRIES),
  });

  const previewHttpOnlyCount =
    IS_STATIC_PREVIEW && preview
      ? preview.channels.filter((ch) => isHttpOnlyChannel(ch.routes)).length
      : 0;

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
    >
      <div className="sheet">
        <div className="sheet-head">
          <h2 id="import-modal-title" tabIndex={-1}>
            {step === 'preview'
              ? t(locale, '导入预览')
              : editingSource
                ? t(locale, '编辑节目来源')
                : t(locale, '添加节目单')}
          </h2>
          {onOpenSettings && step === 'input' && (
            <button type="button" onClick={onOpenSettings} disabled={loading}
              title={t(locale, '设置与备份')} aria-label={t(locale, '设置与备份')}
              className="ml-auto tool-button">
              <Settings size={18} aria-hidden="true" />
            </button>
          )}
          <ModalCloseButton label={t(locale, '关闭')} onClose={onClose} />
        </div>

        {/* Body */}
        <div className="sheet-body">
          {step === 'input' ? (
            <fieldset disabled={loading} className="min-w-0 space-y-5">
              <div
                className="method-tabs"
                role="tablist"
                aria-label={t(locale, '导入方式')}
              >
                {importMethods.map(({ mode: itemMode, title, icon: Icon }) => {
                  const active = mode === itemMode;
                  return (
                    <button
                      key={itemMode}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (mode !== itemMode && readingFile) {
                          fileSequence.current++;
                          setReadingFile(false);
                        }
                        setMode(itemMode);
                        setErrorMsg(null);
                      }}
                    >
                      <Icon className="hidden min-[390px]:block w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t(locale, title)}</span>
                    </button>
                  );
                })}
              </div>

              {/* Mode-specific input */}
              {mode === 'url' && (
                <div className="space-y-2">
                  <div className="flex items-baseline flex-wrap justify-between gap-x-2">
                    <label htmlFor="playlist-url-input" className="text-sm font-medium text-secondary">
                      {t(locale, '节目单地址')}
                    </label>
                    <span className="text-xs text-muted">{limits}</span>
                  </div>
                  <input
                    id="playlist-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      setErrorMsg(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handlePreviewClick();
                    }}
                    placeholder="https://example.com/tv.m3u"
                    className="field"
                  />
                  <p className="text-[13px] leading-5 text-muted">
                    {t(
                      locale,
                      allowPrivateNetworks
                        ? '支持公网与局域网 HTTP/HTTPS 地址，不含账号或密码'
                        : '仅限公网 HTTP/HTTPS 地址，不含账号或密码'
                    )}
                  </p>
                </div>
              )}

              {mode === 'file' && (
                <div className="space-y-2">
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
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDraggingFile(true);
                    }}
                    onDragLeave={() => setDraggingFile(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDraggingFile(false);
                      void handleFileChange(event.dataTransfer.files[0] ?? null);
                    }}
                    className={`w-full px-4 py-7 rounded-xl border border-dashed hover:border-accent transition-colors flex flex-col items-center justify-center gap-2 text-center [&>*]:pointer-events-none ${
                      draggingFile ? 'border-accent bg-accent/10' : 'border-muted/50 bg-canvas'
                    }`}
                  >
                    <Upload className="w-5 h-5 mb-1 text-accent" aria-hidden="true" />
                    <span className="max-w-full truncate text-sm font-medium">
                      {readingFile ? t(locale, '读取中…') : selectedFileName || t(locale, editingSource ? '更换文件' : '选择或拖入文件')}
                    </span>
                    <span className="text-xs text-muted text-balance">
                      {selectedFileName
                        ? `${fileEncoding} · ${formatByteSize(fileByteLength)}`
                        : <>M3U / M3U8 / TXT · UTF-8 / GBK<br />{limits}</>}
                    </span>
                  </button>
                </div>
              )}

              {mode === 'paste' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="playlist-paste-input"
                      className="text-sm font-medium text-secondary"
                    >
                      {t(locale, '节目单内容')}
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText(SAMPLE_M3U_CONTENT);
                          setSourceName(SAMPLE_M3U_NAME);
                          setErrorMsg(null);
                        }}
                        className="min-h-8 px-2 rounded-md text-xs font-medium text-accent hover:bg-accent/10"
                      >
                        {t(locale, 'M3U 示例')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText(SAMPLE_TXT_CONTENT);
                          setSourceName(SAMPLE_TXT_NAME);
                          setErrorMsg(null);
                        }}
                        className="min-h-8 px-2 rounded-md text-xs font-medium text-accent hover:bg-accent/10"
                      >
                        {t(locale, 'TXT 示例')}
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="playlist-paste-input"
                    rows={6}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder={t(locale, '粘贴 M3U 或 TXT 内容')}
                    className="field py-3 text-xs font-mono leading-relaxed"
                  />
                  <p className="text-xs text-muted">{limits}</p>
                </div>
              )}

              {/* Source Name */}
              <div className="space-y-2">
                <label
                  htmlFor="source-name-input"
                  className="block text-sm font-medium text-secondary"
                >
                  {t(locale, '来源名称')} <span className="text-xs font-normal text-muted">{t(locale, '（选填）')}</span>
                </label>
                <input
                  id="source-name-input"
                  type="text"
                  value={sourceName}
                  onChange={(e) => setSourceName(e.target.value)}
                  className="field"
                />
              </div>

              {/* Auto-complete language option */}
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCompleteLanguage}
                  onChange={(e) => setAutoCompleteLanguage(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-accent"
                />
                <span className="text-[13px] leading-5 text-secondary">
                  {t(locale, '自动补全地区和语言')}
                </span>
              </label>

            </fieldset>
          ) : (
            preview && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-base leading-6 tabular-nums text-foreground">
                    <span className="inline-block font-medium text-accent">
                      {t(locale, '合并后 {count} 个频道', { count: formatNumber(locale, preview.channels.length) })}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="inline-block">
                      {t(locale, '{count} 条线路', { count: formatNumber(locale, preview.totalRoutes) })}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="inline-block">
                      {t(locale, '{count} 个分组', { count: formatNumber(locale, preview.groups.length) })}
                    </span>
                  </p>
                  <p className="text-xs font-mono text-muted">
                    <span className="sr-only">{t(locale, '格式')} </span>{preview.format.toUpperCase()}
                    <span aria-hidden="true"> · </span>
                    <span className="sr-only">{t(locale, '编码')} </span>{preview.encoding}
                  </p>
                </div>

                {(preview.skippedInvalidUrls > 0 || preview.skippedMalformedLines > 0 || previewHttpOnlyCount > 0) && (
                  <div role="status" className="space-y-1 text-[13px] leading-5 text-muted">
                    {previewHttpOnlyCount > 0 && (
                      <p>{t(locale, '其中 {count} 个频道仅含 HTTP 线路，预览版将置灰', {
                        count: formatNumber(locale, previewHttpOnlyCount),
                      })}</p>
                    )}
                    {preview.skippedInvalidUrls > 0 && (
                      <p>{t(locale, '已跳过 {count} 个无效或受限地址', {
                        count: formatNumber(locale, preview.skippedInvalidUrls),
                      })}</p>
                    )}
                    {preview.skippedMalformedLines > 0 && (
                      <p>{t(locale, '已忽略 {count} 行无法识别的内容', {
                        count: formatNumber(locale, preview.skippedMalformedLines),
                      })}</p>
                    )}
                  </div>
                )}

                <details className="text-[13px] text-muted leading-5">
                  <summary className="cursor-pointer w-fit hover:text-accent">{t(locale, '线路合并规则')}</summary>
                  <p className="mt-2">{t(
                    locale,
                    '地址或有效 tvg-id 相同的线路会合并。同一来源中，名称、分组和属性都相同的线路也可能合并。'
                  )}</p>
                </details>

                <div className="relative">
                  <Search className="absolute left-3 top-3 text-muted pointer-events-none" size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    placeholder={t(locale, '搜索频道或分组')}
                    aria-label={t(locale, '搜索频道或分组')}
                    className="field min-h-10 pl-10"
                  />
                </div>

                {filteredPreviewChannels.length > 120 && (
                  <p className="text-xs text-secondary">
                    {t(locale, '仅显示前 120 条，可搜索全部 {count} 个频道', { count: preview.channels.length })}
                  </p>
                )}
                {/* Preview channel list */}
                <div className="preview-list">
                  {!filteredPreviewChannels.length && (
                    <p className="p-5 text-sm text-center text-muted">{t(locale, '没找到频道')}</p>
                  )}
                  {filteredPreviewChannels.slice(0, 120).map((ch, idx) => {
                    const previewHttpOnly = IS_STATIC_PREVIEW && isHttpOnlyChannel(ch.routes);
                    const previewHint = t(locale, '预览版仅支持浏览器能直连的 HTTPS 线路');
                    return (
                      <div
                        key={`${ch.identityKey}-${idx}`}
                        title={previewHttpOnly ? previewHint : undefined}
                        className={`flex items-center gap-3 min-h-14 text-sm pr-2 ${previewHttpOnly ? 'preview-unavailable' : ''}`}
                      >
                        <span className="font-mono text-[13px] text-muted" aria-hidden="true">{String(idx + 1).padStart(2, '0')}</span>
                        <div className="min-w-0 flex-1">
                          <div className={`font-medium truncate ${previewHttpOnly ? 'text-muted' : 'text-foreground'}`}>
                            {ch.name}
                          </div>
                          <div className="text-xs text-muted flex items-center gap-2 truncate">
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
                        {ch.routes.length > 1 && (
                          <div className="text-xs tabular-nums text-muted whitespace-nowrap shrink-0">
                            {t(locale, '{count} 条线路', { count: ch.routes.length })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 text-[13px] px-5 py-3 bg-[var(--danger-soft)] border-t border-line leading-5 text-danger"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t(locale, errorMsg.key, errorMsg.params)}</span>
          </div>
        )}
        {/* Footer */}
        <div className="sheet-footer">
          {step === 'input' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="quiet-button"
              >
                {t(locale, '取消')}
              </button>
              <button
                type="button"
                onClick={() => void handlePreviewClick()}
                disabled={loading || (mode === 'file' && readingFile)}
                className="primary-action disabled:opacity-60"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{loading ? t(locale, '下载中…') : t(locale, '预览')}</span>
                {!loading && <ArrowRight size={16} aria-hidden="true" />}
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
                className="quiet-button"
              >
                {t(locale, '返回')}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="primary-action"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>
                  {editingSource ? t(locale, '保存') : t(locale, '导入')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </ModalSurface>
  );
}
