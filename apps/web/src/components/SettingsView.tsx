import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown, Database, Download, Info, ListVideo, Monitor, PlayCircle, ShieldCheck, Trash2, Upload } from 'lucide-react';
import type {
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
  ResolvedLocale,
  ThemePreference,
} from '../types';
import { detectLocalRegion, t } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';
import { parseAndValidateBackupJson, type RestoreBackupResult } from '../data/backup';
import { ConfirmDialog } from './ModalSurface';
import { SelectField } from './SelectField';
import { SettingSwitch } from './SettingSwitch';
import './settings.css';

const sections = [
  { id: 'sources', name: '节目来源', icon: ListVideo },
  { id: 'general', name: '语言与外观', icon: Monitor },
  { id: 'network', name: '联网与隐私', icon: ShieldCheck },
  { id: 'playback', name: '播放偏好', icon: PlayCircle },
  { id: 'backup', name: '备份与数据', icon: Database },
] as const;

interface SettingsViewProps {
  locale: ResolvedLocale;
  sourceManagement: ReactNode;
  languagePref: LanguagePreference;
  preferences: PlaybackPreferences;
  permissions: NetworkPermissions;
  serverSupportsPrivateNetworks: boolean;
  onChangeLanguage: (lang: LanguagePreference) => void;
  onChangePreferences: (next: Partial<PlaybackPreferences>) => void;
  onChangePermissions: (next: Partial<NetworkPermissions>) => void;
  onExportBackup: () => void;
  onRestoreBackup: (restored: RestoreBackupResult) => { ok: boolean; message: string };
  onClearAllData: () => boolean;
}

function SwitchRow(props: ComponentProps<typeof SettingSwitch> & { id: string }) {
  return (
    <div className="setting-row">
      <label htmlFor={props.id}>{props.label}</label>
      <SettingSwitch {...props} />
    </div>
  );
}

function SectionTitle({ title, helpLabel, children }: {
  title: string;
  helpLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex items-center gap-1">
        <h2 className="section-title">{title}</h2>
        <button type="button" className="tool-button" aria-label={helpLabel}
          title={helpLabel} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Info size={16} aria-hidden="true" />
        </button>
      </div>
      {open && <div className="section-help">{children}</div>}
    </>
  );
}

function SettingsIndex({ locale }: { locale: ResolvedLocale }) {
  const [current, setCurrent] = useState<string>('sources');

  useEffect(() => {
    const targets = sections.map(({ id }) => document.getElementById(`settings-${id}`)!);
    const update = () => {
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      const top = (document.querySelector('.app-header')?.clientHeight ?? 0) + 48;
      const focused = targets.indexOf(document.activeElement as HTMLElement);
      let index = 0;
      targets.forEach((section, i) => {
        if (section.getBoundingClientRect().top <= top) index = i;
      });
      if (atEnd && window.scrollY > 0) {
        // Short sections near the end cannot scroll all the way to the header.
        index = focused >= 0 && targets[focused].getBoundingClientRect().top >= top - 48
          ? focused : targets.length - 1;
      }
      setCurrent(sections[index].id);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const observer = new ResizeObserver(update);
    targets.forEach(target => observer.observe(target));
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const jumpTo = (id: string) => {
    const section = document.getElementById(`settings-${id}`);
    setCurrent(id);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="settings-index">
      <h1>{t(locale, '设置')}</h1>
      <nav aria-label={t(locale, '设置')}>
        {sections.map(({ id, name, icon: Icon }) => (
          <button key={id} type="button" aria-current={current === id ? 'location' : undefined}
            onClick={() => jumpTo(id)}>
            <Icon size={16} aria-hidden="true" /> {t(locale, name)}
          </button>
        ))}
      </nav>
      <label className="settings-jump">
        {t(locale, '跳转到')} <ChevronDown size={16} aria-hidden="true" />
        <select aria-label={t(locale, '跳转到')} value="" onChange={(e) => jumpTo(e.target.value)}>
          <option value="" disabled>{t(locale, '跳转到')}</option>
          {sections.map(({ id, name }) => <option key={id} value={id}>{t(locale, name)}</option>)}
        </select>
      </label>
    </div>
  );
}

export function SettingsView({
  locale,
  sourceManagement,
  languagePref,
  preferences,
  permissions,
  serverSupportsPrivateNetworks,
  onChangeLanguage,
  onChangePreferences,
  onChangePermissions,
  onExportBackup,
  onRestoreBackup,
  onClearAllData,
}: SettingsViewProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [pending, setPending] = useState<RestoreBackupResult | 'clear' | null>(null);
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
      setPending(parseAndValidateBackupJson(text));
    } catch {
      if (sequence !== restoreSequence.current) return;
      setFeedback({ kind: 'err', text: t(locale, '备份文件格式无效或已损坏。') });
    }
  };

  return (
    <section className="settings-page">
      <SettingsIndex locale={locale} />
      <div className="settings-content">
        <div id="settings-sources" tabIndex={-1}>{sourceManagement}</div>

        <div id="settings-general" tabIndex={-1}>
          <h2 className="section-title">{t(locale, '语言与外观')}</h2>
          <div className="settings-rows">
            <div className="setting-row">
              <label htmlFor="pref-language">{t(locale, '语言')}</label>
              <SelectField
                id="pref-language"
                value={languagePref}
                onChange={(e) => onChangeLanguage(e.currentTarget.value as LanguagePreference)}
              >
                <option value="system">{t(locale, '跟随系统')}</option>
                <option value="zh-CN" lang="zh-CN">简体中文</option>
                <option value="en" lang="en">English</option>
              </SelectField>
            </div>

            <div className="setting-row">
              <label htmlFor="pref-theme">{t(locale, '主题')}</label>
              <SelectField
                id="pref-theme"
                value={preferences.theme}
                onChange={(e) => onChangePreferences({ theme: e.currentTarget.value as ThemePreference })}
              >
                <option value="dark">{t(locale, '深色')}</option>
                <option value="light">{t(locale, '浅色')}</option>
                <option value="system">{t(locale, '跟随系统')}</option>
              </SelectField>
            </div>
          </div>
        </div>

        <div id="settings-network" tabIndex={-1}>
          <SectionTitle title={t(locale, '联网与隐私')} helpLabel={t(locale, '查看联网与隐私说明')}>
            {!IS_STATIC_PREVIEW && <p>{t(locale, '允许联网后可下载远程节目单和检测线路。')}</p>}
            {!IS_STATIC_PREVIEW && (
              <p>
                {t(
                  locale,
                  serverSupportsPrivateNetworks
                    ? '开启本机和局域网地址后，可导入、检测和播放内网 HTTP/HTTPS 节目单与线路，并兼容本机代理 Fake-IP。'
                    : '当前服务未开启局域网访问，可在启动时设置 JINGKAN_ALLOW_PRIVATE_NETWORK=1。'
                )}
              </p>
            )}
            <p>{t(locale, '开启台标会向外部服务器请求图片。')}</p>
            <p>{t(locale, '导入时按 iptv-org 规则补全地区和语言。')}</p>
            <p>{t(locale, '本机地区')} · {localRegion.regionLabel} · {localRegion.timeZone}</p>
            <p>{t(locale, '根据系统语言和时区判断，不查询 IP 或 GPS')}</p>
          </SectionTitle>
          <div className="settings-rows">
            {!IS_STATIC_PREVIEW && (
              <SwitchRow
                id="perm-playlist-net"
                label={t(locale, '允许节目单联网')}
                checked={permissions.allowPlaylistNetwork}
                onChange={(value) => onChangePermissions({ allowPlaylistNetwork: value })}
              />
            )}
            {!IS_STATIC_PREVIEW && (
              <SwitchRow
                id="perm-private-net"
                label={t(locale, '允许本机和局域网地址')}
                checked={serverSupportsPrivateNetworks && permissions.allowPrivateNetworks}
                disabled={!serverSupportsPrivateNetworks}
                onChange={(value) => onChangePermissions({ allowPrivateNetworks: value })}
              />
            )}
            <SwitchRow
              id="perm-channel-logos"
              label={t(locale, '从网络加载台标')}
              checked={permissions.showChannelLogos}
              onChange={(value) => onChangePermissions({ showChannelLogos: value })}
            />
            <SwitchRow
              id="perm-lang-lookup"
              label={t(locale, '自动补全地区和语言')}
              checked={permissions.allowLanguageLookup}
              onChange={(value) => onChangePermissions({ allowLanguageLookup: value })}
            />
          </div>
        </div>

        <div id="settings-playback" tabIndex={-1}>
          <h2 className="section-title">{t(locale, '播放偏好')}</h2>
          <div className="settings-rows">
            <SwitchRow
              id="pref-audio-only"
              label={t(locale, '默认只听声音')}
              checked={preferences.audioOnlyDefault}
              onChange={(value) => onChangePreferences({ audioOnlyDefault: value })}
            />
            <SwitchRow
              id="pref-bg-play"
              label={t(locale, '后台播放')}
              checked={preferences.backgroundPlayback}
              onChange={(value) => onChangePreferences({ backgroundPlayback: value })}
            />
            <SwitchRow
              id="pref-failover"
              label={t(locale, '播放失败时自动换线')}
              checked={preferences.autoFailover}
              onChange={(value) => onChangePreferences({ autoFailover: value })}
            />
            <div className="setting-row">
              <label htmlFor="pref-timeout">{t(locale, '换线前等待')}</label>
              <SelectField
                id="pref-timeout"
                value={preferences.failoverTimeoutSec}
                onChange={(e) =>
                  onChangePreferences({
                    failoverTimeoutSec: Number(e.target.value),
                  })
                }
                className="tabular-nums"
              >
                {[5, 8, 12, 15, 20].map((sec) => (
                  <option key={sec} value={sec}>
                    {t(locale, '{sec} 秒', { sec })}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>
        </div>

        <div id="settings-backup" tabIndex={-1}>
          <SectionTitle title={t(locale, '备份与数据')} helpLabel={t(locale, '查看备份说明')}>
            {t(locale, 'JSON 备份包含节目来源、频道、收藏和播放偏好。')}
          </SectionTitle>
          <div className="backup-actions space-y-3 pt-4">
            <p className="text-[13px] leading-5 text-muted">
              {t(locale, '备份未加密，可能含来源地址和令牌')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    onExportBackup();
                    setFeedback({ kind: 'ok', text: t(locale, '备份已导出') });
                  } catch {
                    setFeedback({ kind: 'err', text: t(locale, '备份导出失败，请重试。') });
                  }
                }}
                className="quiet-button bg-surface border border-field-line"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{t(locale, '导出备份')}</span>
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
                className="quiet-button bg-surface border border-field-line"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{t(locale, '恢复备份')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  restoreSequence.current++;
                  setPending('clear');
                }}
                className="quiet-button text-danger hover:bg-[var(--danger-soft)] hover:text-danger sm:ml-auto"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>{t(locale, '清除所有数据')}</span>
              </button>
            </div>

            {pending && (
              <ConfirmDialog
                locale={locale}
                title={t(locale, pending === 'clear' ? '清除所有数据' : '恢复备份')}
                message={pending === 'clear'
                  ? t(locale, '将删除本机的来源、频道、收藏和播放记录，并重置设置。已导出的备份会保留。')
                  : t(locale, '将用备份中的 {sources} 个来源和 {channels} 个频道覆盖本机数据，清空最近播放，重置语言、联网和台标权限。', {
                      sources: pending.sources.length, channels: pending.channels.length,
                    })}
                action={t(locale, pending === 'clear' ? '确认清空' : '确认恢复')}
                onCancel={() => {
                  if (pending !== 'clear') setFeedback({ kind: 'ok', text: t(locale, '已取消恢复') });
                  setPending(null);
                }}
                onConfirm={() => {
                  setPending(null);
                  if (pending !== 'clear') {
                    const result = onRestoreBackup(pending);
                    setFeedback({ kind: result.ok ? 'ok' : 'err', text: result.message });
                  } else if (!onClearAllData()) {
                    setFeedback({ kind: 'err', text: t(locale, '清除失败，请检查浏览器存储后重试。') });
                  }
                }}
              />
            )}

            {feedback && (
              <div
                role={feedback.kind === 'ok' ? 'status' : 'alert'}
                className={`text-[13px] leading-5 ${
                  feedback.kind === 'ok'
                    ? 'text-accent'
                    : 'text-danger'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
