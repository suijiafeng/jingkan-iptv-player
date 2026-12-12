import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import type {
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
  ResolvedLocale,
  ThemePreference,
} from '../types';
import { detectLocalRegion, t } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';

interface SettingsViewProps {
  locale: ResolvedLocale;
  sourceManagement: ReactNode;
  languagePref: LanguagePreference;
  preferences: PlaybackPreferences;
  permissions: NetworkPermissions;
  onChangeLanguage: (lang: LanguagePreference) => void;
  onChangePreferences: (next: Partial<PlaybackPreferences>) => void;
  onChangePermissions: (next: Partial<NetworkPermissions>) => void;
  onExportBackup: () => void;
  onImportBackupText: (jsonText: string) => { ok: boolean; message: string };
  onClearAllData: () => boolean;
}

function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D6B] ${
        checked ? 'bg-[#2E7D6B]' : 'bg-slate-300 dark:bg-white/15'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function SettingsView({
  locale,
  sourceManagement,
  languagePref,
  preferences,
  permissions,
  onChangeLanguage,
  onChangePreferences,
  onChangePermissions,
  onExportBackup,
  onImportBackupText,
  onClearAllData,
}: SettingsViewProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const restoreSequence = useRef(0);
  useEffect(() => () => { restoreSequence.current++; }, []);

  const localRegion = detectLocalRegion(locale);

  const handleRestoreFile = async (file: File | null) => {
    if (!file) return;
    const sequence = ++restoreSequence.current;
    if (backupInputRef.current) backupInputRef.current.value = '';
    try {
      const text = await file.text();
      if (sequence !== restoreSequence.current) return;
      const result = onImportBackupText(text);
      setFeedback({ kind: result.ok ? 'ok' : 'err', text: result.message });
    } catch {
      if (sequence !== restoreSequence.current) return;
      setFeedback({ kind: 'err', text: t(locale, '备份文件格式无效或已损坏。') });
    }
  };

  return (
    <section className="max-w-3xl mx-auto space-y-8 pb-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '设置')}
        </h1>
      </div>

      {sourceManagement}

      {/* 1. General & Appearance */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '通用与界面')}
        </h2>
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/8">
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-md">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {t(locale, '界面语言')}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t(
                  locale,
                  '切换界面语言不会中断当前播放，也不会修改频道名称、来源名称或自定义分组。'
                )}
              </p>
            </div>
            <div
              className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] shrink-0"
              role="radiogroup"
              aria-label={t(locale, '界面语言')}
            >
              {(
                [
                  { id: 'system', label: t(locale, '跟随系统') },
                  { id: 'zh-CN', label: '简体中文' },
                  { id: 'en', label: 'English' },
                ] as { id: LanguagePreference; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={languagePref === opt.id}
                  onClick={() => onChangeLanguage(opt.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    languagePref === opt.id
                      ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t(locale, '外观主题')}
            </div>
            <div
              className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] shrink-0"
              role="radiogroup"
              aria-label={t(locale, '外观主题')}
            >
              {(
                [
                  { id: 'dark', label: t(locale, '深色') },
                  { id: 'light', label: t(locale, '浅色') },
                  { id: 'system', label: t(locale, '跟随系统') },
                ] as { id: ThemePreference; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={preferences.theme === opt.id}
                  onClick={() =>
                    onChangePreferences({ theme: opt.id })
                  }
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    preferences.theme === opt.id
                      ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Network & Privacy Permissions */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '联网与隐私授权')}
        </h2>
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/8">
          {!IS_STATIC_PREVIEW && (
            <div className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <label
                  htmlFor="perm-playlist-net"
                  className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
                >
                  {t(locale, '节目来源联网授权')}
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t(locale, '允许拉取远程节目单链接、检测地址可用性等联网操作。')}
                </p>
              </div>
              <ToggleSwitch
                id="perm-playlist-net"
                checked={permissions.allowPlaylistNetwork}
                onChange={(val) =>
                  onChangePermissions({ allowPlaylistNetwork: val })
                }
                label={t(locale, '节目来源联网授权')}
              />
            </div>
          )}

          <div className="p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="perm-channel-logos"
                className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
              >
                {t(locale, '显示频道台标')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '默认关闭。开启后将向台标所在外部服务器发起图片请求。')}
              </p>
            </div>
            <ToggleSwitch
              id="perm-channel-logos"
              checked={permissions.showChannelLogos}
              onChange={(val) =>
                onChangePermissions({ showChannelLogos: val })
              }
              label={t(locale, '显示频道台标')}
            />
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="perm-lang-lookup"
                className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
              >
                {t(locale, '自动补全语言 (iptv-org)')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '导入时根据频道标识与公开数据库补全地区与语言字段。')}
              </p>
            </div>
            <ToggleSwitch
              id="perm-lang-lookup"
              checked={permissions.allowLanguageLookup}
              onChange={(val) =>
                onChangePermissions({ allowLanguageLookup: val })
              }
              label={t(locale, '自动补全语言 (iptv-org)')}
            />
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {t(locale, '本地地区识别')}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '仅参考系统语言与时区，不进行 IP 查询或 GPS 定位。')}
              </p>
            </div>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300 shrink-0">
              {localRegion.regionLabel} · {localRegion.timeZone}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Playback Preferences */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '播放偏好')}
        </h2>
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/8">
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="pref-audio-only"
                className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
              >
                {t(locale, '默认纯音频模式')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '以省电纯音频方式播放频道，不渲染视频画面。')}
              </p>
            </div>
            <ToggleSwitch
              id="pref-audio-only"
              checked={preferences.audioOnlyDefault}
              onChange={(val) =>
                onChangePreferences({ audioOnlyDefault: val })
              }
              label={t(locale, '默认纯音频模式')}
            />
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="pref-bg-play"
                className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
              >
                {t(locale, '后台播放')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '切换至其他页面或应用内浮窗时保持音频继续播放。')}
              </p>
            </div>
            <ToggleSwitch
              id="pref-bg-play"
              checked={preferences.backgroundPlayback}
              onChange={(val) =>
                onChangePreferences({ backgroundPlayback: val })
              }
              label={t(locale, '后台播放')}
            />
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="pref-failover"
                className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
              >
                {t(locale, '线路故障自动切换')}
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(locale, '连接超时或发生媒体错误时自动尝试当前频道的其他线路。')}
              </p>
            </div>
            <ToggleSwitch
              id="pref-failover"
              checked={preferences.autoFailover}
              onChange={(val) =>
                onChangePreferences({ autoFailover: val })
              }
              label={t(locale, '线路故障自动切换')}
            />
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <label
              htmlFor="pref-timeout"
              className="text-sm font-medium text-slate-900 dark:text-slate-100"
            >
              {t(locale, '故障切换超时')}
            </label>
            <select
              id="pref-timeout"
              value={preferences.failoverTimeoutSec}
              onChange={(e) =>
                onChangePreferences({
                  failoverTimeoutSec: Number(e.target.value),
                })
              }
              className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#0C1018] border border-slate-200 dark:border-white/10 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
            >
              {[5, 8, 12, 15, 20].map((sec) => (
                <option key={sec} value={sec}>
                  {t(locale, '{sec} 秒', { sec })}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4. Local Backup & Data */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '本地备份与数据')}
        </h2>
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 p-5 space-y-4">
          <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <p>
              {t(
                locale,
                '备份包含来源、频道、收藏及播放偏好，不包含最近播放、界面语言和联网/台标授权。恢复备份会替换当前资料并重置相关许可。'
              )}
            </p>
            <p>
              {t(locale, '备份文件未加密，可能包含完整来源地址与令牌，请妥善保存。')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                try {
                  onExportBackup();
                  setFeedback({ kind: 'ok', text: t(locale, '已导出备份文件') });
                } catch {
                  setFeedback({ kind: 'err', text: t(locale, '备份导出失败，请重试。') });
                }
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '导出 JSON 备份')}</span>
            </button>

            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleRestoreFile(e.target.files?.[0] ?? null)}
              className="hidden"
              id="backup-file-restore"
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '恢复 JSON 备份')}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '清除所有数据')}</span>
            </button>
          </div>

          {confirmClear && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-rose-700 dark:text-rose-300">
                {t(
                  locale,
                  '确认清除所有本地数据？将移除来源、频道、收藏、最近播放并重置偏好设置（不会影响已导出的文件）。'
                )}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {t(locale, '取消')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    restoreSequence.current++;
                    if (!onClearAllData()) {
                      setFeedback({ kind: 'err', text: t(locale, '清除失败，请检查浏览器存储后重试。') });
                      return;
                    }
                    setConfirmClear(false);
                    setFeedback({ kind: 'ok', text: t(locale, '已清除所有本地数据') });
                  }}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-white bg-rose-600 hover:bg-rose-700"
                >
                  {t(locale, '确认删除')}
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
