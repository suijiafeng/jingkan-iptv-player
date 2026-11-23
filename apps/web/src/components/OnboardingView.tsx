import { FileText, Link2, Upload } from 'lucide-react';
import type { ResolvedLocale } from '../types';
import type { ImportMode } from './ImportModal';
import { t } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';

interface OnboardingViewProps {
  locale: ResolvedLocale;
  onStartImport: (mode: ImportMode) => void;
}

const HERO_BACKDROP =
  `${import.meta.env.BASE_URL}src/assets/images/player_standby_backdrop_1795420173934.jpg`;

export function OnboardingView({ locale, onStartImport }: OnboardingViewProps) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-10">
      {/* Main hero split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance leading-tight">
            {t(locale, '安静看电视，不打扰，不内置源')}
          </h1>

          <p className="text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
            {t(
              locale,
              '应用不内置节目来源。请自行添加可信且有权使用的 M3U 或 TXT 节目单，所有数据仅保存在本机，无需注册账号。'
            )}
          </p>

          {IS_STATIC_PREVIEW && (
            <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
              {t(locale, '静态预览仅播放浏览器可直连的 HTTPS 线路。「直接粘贴」里可以填入公开测试节目单。')}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {!IS_STATIC_PREVIEW && (
              <button
                type="button"
                onClick={() => onStartImport('url')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Link2 className="w-4 h-4" aria-hidden="true" />
                <span>{t(locale, '添加节目单链接')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onStartImport('file')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${
                IS_STATIC_PREVIEW
                  ? 'text-white bg-[#2E7D6B] hover:bg-[#256657]'
                  : 'text-slate-800 dark:text-slate-100 bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/12 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
              }`}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '从文件导入')}</span>
            </button>

            <button
              type="button"
              onClick={() => onStartImport('paste')}
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, '直接粘贴')}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative w-full h-60 sm:h-72 lg:h-full min-h-[260px] rounded-2xl overflow-hidden bg-[#0E131B] border border-slate-200 dark:border-white/10">
            <img
              src={HERO_BACKDROP}
              alt={t(locale, '静看 TV')}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex items-end p-5">
              <div className="text-xs text-slate-200/90 leading-relaxed">
                {t(
                  locale,
                  '单份节目单上限 8 MiB、20,000 条。仅接受公网 HTTP/HTTPS 地址，不接受含账号密码、本机或局域网地址。'
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Start + Supported Format reference */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6 border-t border-slate-200 dark:border-white/8">
        <div className="lg:col-span-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t(locale, '快速使用')}
          </h2>
          <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            {[
              t(
                locale,
                IS_STATIC_PREVIEW
                  ? '导入本地 M3U / TXT 文件，或直接粘贴节目单内容。'
                  : '选择添加远程节目单链接，或导入本地 M3U / TXT 文件。'
              ),
              t(locale, '点击「预览」确认编码、频道数量与多线路合并结果后保存。'),
              t(locale, '按名称搜索或按来源、分组、地区与语言筛选，点击即可播放。'),
              t(locale, '多线路频道可在播放器中点击「线路」手动切换，故障时自动尝试下一线路。'),
            ].map((stepText, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="font-mono tabular-nums text-xs font-medium text-[#2E7D6B] dark:text-[#4DB6A0] pt-0.5 shrink-0">
                  0{idx + 1}.
                </span>
                <span className="leading-relaxed">{stepText}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t(locale, '支持的节目单格式')}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 p-4 space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                M3U / M3U8 (UTF-8 · GBK)
              </div>
              <pre className="text-[11px] font-mono leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all">
{`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="1080p" group-title="综合",示例频道
https://example.com/live/hd.m3u8`}
              </pre>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 p-4 space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {locale === 'en' ? 'TXT (#genre# · $Route)' : 'TXT (#genre# · $线路名)'}
              </div>
              <pre className="text-[11px] font-mono leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all">
{`综合,#genre#
示例频道,https://example.com/live/demo.m3u8$主线路`}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
