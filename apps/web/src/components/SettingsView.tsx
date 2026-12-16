import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Download, HardDrive, Monitor, ShieldCheck, SlidersHorizontal, Trash2, Upload,
  type LucideIcon,
} from 'lucide-react';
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

const SETTINGS_ROWS = 'border-t border-slate-200 dark:border-white/10 divide-y divide-slate-200/70 dark:divide-white/6';

function GroupTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm lg:text-lg font-semibold text-slate-900 dark:text-slate-100">
      <Icon className="hidden lg:block size-[18px] text-[#2E7D6B] dark:text-[#78BBAE]" strokeWidth={1.75} aria-hidden="true" />
      {children}
    </h2>
  );
}

// A small preview of the player and channel sidebar in each theme.
function ThemePreview({ theme }: { theme: ThemePreference }) {
  const screen = (light: boolean) => (
    <g>
      <rect width="96" height="52" fill={light ? '#F6F7F9' : '#0B0E14'} />
      <path d="M6 6h12 M39 6h5m4 0h5m4 0h5" stroke={light ? '#64748B' : '#94A3B8'} strokeWidth="2" strokeLinecap="round" />
      <rect x="5" y="12" width="56" height="32" rx="3" fill={light ? '#D4DFE1' : '#243337'} />
      <path d="M30 23v10l8-5z" fill={light ? '#2E7D6B' : '#7AC8B8'} />
      <rect x="65" y="12" width="26" height="8" rx="2" fill={light ? '#C0E1DA' : '#21483F'} />
      <path d="M69 16h14" stroke={light ? '#2E7D6B' : '#7AC8B8'} strokeWidth="2" strokeLinecap="round" />
      <path d="M69 25h18m-18 8h13m-13 8h16" stroke={light ? '#96A3B3' : '#526070'} strokeWidth="2" strokeLinecap="round" />
    </g>
  );
  return (
    <svg viewBox="0 0 96 52" aria-hidden="true" className="hidden lg:block w-full rounded-md ring-1 ring-slate-300 dark:ring-white/15">
      {screen(theme === 'light')}
      {theme === 'system' && <svg width="48" height="52" overflow="hidden">{screen(true)}</svg>}
    </svg>
  );
}

function SettingsChoices<T extends string>({ label, options, selected, onSelect }: {
  label: string;
  options: { value: T; label: string; preview?: ThemePreference }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  const name = useId();
  const showPreviews = options.some(option => option.preview);
  return (
    <div role="radiogroup" aria-label={label}
      className={`grid shrink-0 grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] lg:w-72 ${
        showPreviews ? 'lg:gap-3 lg:p-0 lg:bg-transparent dark:lg:bg-transparent' : 'lg:rounded-lg dark:lg:bg-white/[0.06]'
      }`}
    >
      {options.map(option => (
        <label key={option.value} className="cursor-pointer">
          <input
            type="radio"
            name={name}
            checked={selected === option.value}
            value={option.value}
            onChange={() => onSelect(option.value)}
            className="peer sr-only"
          />
          <span className={`flex h-full min-h-10 items-center justify-center rounded-lg px-1 py-2 text-xs lg:text-sm font-medium transition-colors
            peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#2E7D6B] dark:peer-focus-visible:outline-[#4DB6A0]
            text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200
            peer-checked:bg-white dark:peer-checked:bg-[#1E2634] peer-checked:text-slate-900 dark:peer-checked:text-slate-100 peer-checked:shadow-sm
            ${option.preview
              ? 'lg:flex-col lg:gap-1.5 lg:p-0 lg:peer-checked:shadow-none lg:peer-checked:bg-transparent dark:lg:peer-checked:bg-transparent lg:peer-checked:[&>svg]:outline-2 lg:peer-checked:[&>svg]:outline-[#2E7D6B] dark:lg:peer-checked:[&>svg]:outline-[#4DB6A0]'
              : 'lg:min-h-9 dark:lg:peer-checked:bg-[#293442]'}`}>
            {option.preview && <ThemePreview theme={option.preview} />}
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}

function SwitchRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const descriptionId = id + '-description';
  return (
    <div className="flex items-center justify-between gap-4 min-h-14 py-3 lg:pl-[26px]">
      <div className="space-y-0.5 lg:space-y-1">
        <label htmlFor={id} className="block text-sm lg:text-base font-medium text-slate-900 dark:text-slate-100">
          {label}
        </label>
        {description && (
          <p id={descriptionId} className="text-xs lg:text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? descriptionId : undefined}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E7D6B] dark:focus-visible:outline-[#4DB6A0] ${
          checked ? 'bg-[#2E7D6B]' : 'bg-slate-300 dark:bg-white/15'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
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
    <section className="@container mx-auto max-w-3xl space-y-6 pb-6 lg:max-w-4xl">
      <h1 className="text-xl lg:text-[28px] lg:leading-9 font-semibold text-slate-900 dark:text-slate-100">
        {t(locale, '设置')}
      </h1>

      {sourceManagement}

      <div className="space-y-2">
        <GroupTitle icon={Monitor}>{t(locale, '通用与界面')}</GroupTitle>
        <div className={SETTINGS_ROWS}>
          <div className="flex flex-col justify-between gap-3 py-3 @lg:flex-row @lg:items-center lg:pl-[26px]">
            <div className="text-sm lg:text-base font-medium text-slate-900 dark:text-slate-100">
              {t(locale, '界面语言')}
            </div>
            <SettingsChoices<LanguagePreference>
              label={t(locale, '界面语言')}
              options={[
                { value: 'system', label: t(locale, '跟随系统') },
                { value: 'zh-CN', label: '简体中文' },
                { value: 'en', label: 'English' },
              ]}
              selected={languagePref}
              onSelect={onChangeLanguage}
            />
          </div>

          <div className="flex flex-col justify-between gap-3 py-3 @lg:flex-row @lg:items-center lg:pl-[26px]">
            <div className="text-sm lg:text-base font-medium text-slate-900 dark:text-slate-100">
              {t(locale, '外观主题')}
            </div>
            <SettingsChoices<ThemePreference>
              label={t(locale, '外观主题')}
              options={[
                { value: 'dark', label: t(locale, '深色'), preview: 'dark' },
                { value: 'light', label: t(locale, '浅色'), preview: 'light' },
                { value: 'system', label: t(locale, '跟随系统'), preview: 'system' },
              ]}
              selected={preferences.theme}
              onSelect={theme => onChangePreferences({ theme })}
            />
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <GroupTitle icon={SlidersHorizontal}>{t(locale, '播放偏好')}</GroupTitle>
        <div className={SETTINGS_ROWS}>
          <SwitchRow
            id="pref-audio-only"
            label={t(locale, '默认只播放音频')}
            checked={preferences.audioOnlyDefault}
            onChange={audioOnlyDefault => onChangePreferences({ audioOnlyDefault })}
          />
          <SwitchRow
            id="pref-bg-play"
            label={t(locale, '离开播放页时浮窗播放')}
            checked={preferences.backgroundPlayback}
            onChange={backgroundPlayback => onChangePreferences({ backgroundPlayback })}
          />
          <SwitchRow
            id="pref-failover"
            label={t(locale, '播放失败时自动切换线路')}
            checked={preferences.autoFailover}
            onChange={autoFailover => onChangePreferences({ autoFailover })}
          />
          <div className="flex items-center justify-between gap-4 py-2.5 lg:pl-[26px]">
            <label
              htmlFor="pref-timeout"
              className="text-sm lg:text-base font-medium text-slate-900 dark:text-slate-100"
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
              className="h-10 lg:h-9 px-3 rounded-xl lg:rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:[&>option]:bg-[#141923] text-xs lg:text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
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

      <div className="space-y-2">
        <GroupTitle icon={ShieldCheck}>{t(locale, '联网与隐私')}</GroupTitle>
        <div className={SETTINGS_ROWS}>
          {!IS_STATIC_PREVIEW && (
            <SwitchRow
              id="perm-playlist-net"
              label={t(locale, '允许节目源联网')}
              description={t(locale, '用于获取远程节目单和检测线路。')}
              checked={permissions.allowPlaylistNetwork}
              onChange={allowPlaylistNetwork => onChangePermissions({ allowPlaylistNetwork })}
            />
          )}
          <SwitchRow
            id="perm-channel-logos"
            label={t(locale, '显示频道台标')}
            description={t(locale, '从外部服务器加载图片。')}
            checked={permissions.showChannelLogos}
            onChange={showChannelLogos => onChangePermissions({ showChannelLogos })}
          />
          <SwitchRow
            id="perm-lang-lookup"
            label={t(locale, '导入时在本机补全地区和语言')}
            checked={permissions.allowLanguageLookup}
            onChange={allowLanguageLookup => onChangePermissions({ allowLanguageLookup })}
          />
          <div className="min-h-14 py-3 lg:pl-[26px] flex flex-col @lg:flex-row @lg:items-center justify-between gap-2">
            <div className="text-sm lg:text-base font-medium text-slate-900 dark:text-slate-100">
              {t(locale, '系统地区与时区')}
            </div>
            <div className="min-w-0 text-xs lg:text-sm font-mono text-slate-600 dark:text-slate-300 wrap-anywhere @lg:max-w-[46%] @lg:shrink-0 @lg:text-right">
              {localRegion.regionLabel} · {localRegion.timeZone}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <GroupTitle icon={HardDrive}>{t(locale, '本地备份与数据')}</GroupTitle>
        <div className="border-t border-slate-200 dark:border-white/10 pt-4 lg:pl-[26px] space-y-3">
          <div className="space-y-1 text-xs lg:text-sm lg:leading-[22px] text-slate-500 dark:text-slate-400 leading-relaxed">
            <p>{t(locale, '备份包含节目源、频道、收藏、主题和播放偏好。')}</p>
            <p>{t(locale, '文件未加密，可能包含节目源地址和令牌。')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 lg:gap-2 lg:[&>button]:whitespace-normal">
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
              className="min-h-[42px] lg:min-h-10 px-4 lg:px-2 py-2 rounded-lg text-sm lg:justify-center font-medium text-slate-800 dark:text-slate-100 bg-slate-200/70 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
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
              className="min-h-[42px] lg:min-h-10 px-4 lg:px-2 py-2 rounded-lg text-sm lg:justify-center font-medium text-slate-800 dark:text-slate-100 bg-slate-200/70 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '恢复 JSON 备份')}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[42px] lg:min-h-10 lg:ml-auto px-4 lg:px-2 py-2 rounded-xl lg:rounded-lg text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '清除所有数据')}</span>
            </button>
          </div>

          {confirmClear && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs lg:text-sm text-rose-700 dark:text-rose-300">
                {t(
                  locale,
                  '确认清除所有本地数据？将移除来源、频道、收藏、最近播放并重置偏好设置（不会影响已导出的文件）。'
                )}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[36px] px-3 rounded-lg text-xs lg:text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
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
                  className="min-h-[36px] px-3 rounded-lg text-xs lg:text-sm font-medium text-white bg-rose-600 hover:bg-rose-700"
                >
                  {t(locale, '确认删除')}
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-2.5 text-xs lg:text-sm ${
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
