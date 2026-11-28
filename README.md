<p align="center">
  <img src="./assets/icon.png" width="96" height="96" alt="静看 TV 图标" />
</p>

<h1 align="center">静看 TV</h1>

<p align="center">播放你自己添加的节目单。</p>
<p align="center">Android 手机 · iOS · Android TV · Web</p>

> **三端共用一份代码**：手机与电视分别保留触屏和遥控界面，共用频道库、节目单解析与播放底层。电视版（v1.1.7）见 [Android TV 说明](./README.android-tv.md)，本地及 GitHub Actions 打包见 [统一构建说明](./BUILDING.md)。

**Web 版**位于 `apps/web`，使用独立的 npm 依赖、开发服务和构建流程。[Web 运行说明](./apps/web/README.md)

**下载安装包：[公开下载与版本记录](https://github.com/suijiafeng/jingkan-releases/releases)。** 手机选择名称含 `phone` 的 APK，电视选择名称含 `tv` 的 APK；iOS `.app.zip` 仅供 Mac 上的模拟器使用，不能安装到 iPhone。新版 Android 应用也可在设置中检查更新。

静看 TV 是一款面向 Android 和 iOS 的 IPTV 播放器，支持从链接或文件导入节目单，提供频道筛选、收藏、多线路切换和横屏播放。节目来源、频道、收藏、最近播放与偏好保存在本机，无需注册账号。

**应用不内置节目来源。** 请自行添加可信且有权使用的节目单。

[功能特色](#功能特色) · [快速使用](#快速使用) · [节目单格式](#节目单格式) · [开发运行](#开发运行) · [打包与安装](#打包与安装) · [代码结构](#代码结构)

## 功能特色

| 功能 | 说明 |
| --- | --- |
| 节目单导入 | 支持远程链接和本地 M3U / TXT 文件，兼容 UTF-8、GBK 编码，预览后保存 |
| 频道浏览 | 按名称搜索，按来源、分组、国家或地区、语言筛选 |
| 收藏与最近播放 | 收藏常看频道，从最近列表继续播放 |
| 多线路播放 | 同一播放地址只显示一次。具体分类下后台测速并记住已验证线路，优先使用低延迟可用地址；连接超时或线路报错时自动切源（含未试备用时 15 秒、本轮末条线路 30 秒），也可手动选择 |
| 播放操作 | 支持竖屏、横屏全屏、全屏频道列表、暂停、静音和进度拖动（限支持定位的内容） |
| 手势与浮窗 | 全屏左侧上下拖动调节亮度，右侧调节音量；支持应用内浮窗和设备支持时的系统画中画 |
| 后台播放 | 支持纯音频模式和后台播放，可在设置中调整 |
| 来源管理 | 编辑名称和链接或文件，启用、停用、删除来源，检测地址可用性 |

## 快速使用

1. 首次打开应用，选择「添加节目单链接」或「从文件导入」。
2. 输入链接或选择文件，可为来源设置名称。
3. 点击「预览」，确认频道信息后导入。
4. 在频道列表中搜索或筛选，点击频道开始播放。
5. 同一频道存在多个线路时，点击播放器中的「线路」打开底部面板进行选择。

联网操作需要应用内授权。频道台标默认关闭，可在「设置」中单独开启；导入时选择自动补全语言，会访问 iptv-org 的公开数据库。

## 节目单格式

### M3U

```m3u
#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="720p" group-title="综合",示例频道
https://example.com/live/demo-sd.m3u8
#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="1080p" group-title="综合",示例频道
https://example.com/live/demo-hd.m3u8
```

### TXT

```text
综合,#genre#
示例频道,https://example.com/live/demo.m3u8
```

同一份 TXT 或无频道 ID 的 M3U 中，同名、同分类且节目资料相符的不同地址可作为备用线路。手机同时导入两份节目单时，名称、分类和整组线路都相同且地区、语言标注相容的频道只显示一次。两份来源可以独立管理，停用其中一份后可从另一份继续收看已收藏的频道。

- 单份节目单最多 **8 MiB、20,000 条**。
- 导入的是包含频道条目的节目单；单个频道的 HLS 播放清单不能直接作为频道列表导入。
- 网络地址仅接受 HTTP / HTTPS，不接受包含用户名密码、本机、局域网或其他特殊用途的地址。
- TXT 中的 `$线路名` 备注仅在地址不含查询参数或片段时识别；含 `?` 或 `#` 的地址会完整保留，避免截断认证令牌。
- 视频格式、编码和画中画的实际支持情况取决于系统原生播放器及设备。

## 开发运行

### 环境准备

- Node.js **24.13.0 或更高版本**，使用 npm 管理依赖。
- Android：Android Studio、Android SDK 和 JDK，建议使用 JDK 21。
- iOS：macOS、Xcode 和 CocoaPods。

### 获取代码

```bash
git clone https://github.com/suijiafeng/jingkan-iptv-player.git
cd jingkan-iptv-player
npm ci
```

### Android

启动 Android 模拟器或连接已开启 USB 调试的设备，然后执行：

```bash
npm run android
```

### iOS

在 macOS 上使用模拟器运行（模拟器无需配置 Apple 签名）：

```bash
npm run ios
```

如果本地残留了旧版生成的 `ios/` 目录（例如提示缺少 `TV` Scheme），先重新生成原生工程并安装 CocoaPods 依赖：

```bash
npx expo prebuild --platform ios --clean --no-install --skip-dependency-update react,react-native
pod install --project-directory=ios
npm run ios
```

若要在真实 iPhone / iPad 设备上安装，需在 Xcode 登录 Apple ID（免费个人账号自签 7 天有效，开发者账号 1 年有效），并通过环境变量传入 `Team ID` 与唯一的 `Bundle Identifier`（`app.config.js` 会优先读取环境变量，避免把个人签名信息提交进仓库）：

```bash
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npx expo prebuild --platform ios
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npm run ios:device
```

首次运行会生成对应平台的原生工程并构建应用。`android/` 和 `ios/` 为生成目录，原生配置通过 `app.json`、`app.config.js` 与 `plugins/` 维护。

后续需要单独启动 Metro 开发服务时：

```bash
npm start
```

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm start` | 启动 Expo / Metro 开发服务 |
| `npm run android` | 构建并运行 Android 应用 |
| `npm run ios` | 构建并运行 iOS Debug 应用，需要 Metro 开发服务 |
| `npm run ios:device` | 构建并安装 iOS Release 真机应用，内置脚本，可脱离电脑运行 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run lint` | ESLint 静态检查 |
| `npm run check` | 依次运行类型检查和静态检查 |
| `npm test` | 运行解析、播放状态机、线路择优与 SQLite 备份回归测试 |
| `npm run prebuild` | 生成或更新 Android 原生工程 |
| `npm run build:bundle` | 导出 Android JavaScript 与资源，不生成 APK |
| `npm run release:check` | 预检本地 Android 正式发布环境与签名配置 |
| `npm run release:build` | 本地构建正式签名手机 APK（输出至 `release/`） |
| `npm run release:test` | 本地构建测试 APK（无正式密钥时回退调试签名） |
| `npm run build:android-tv` | 构建 Android TV 32 位 ARM 正式 APK |
| `node scripts/ci-android.cjs phone\|tv` | 统一构建手机或电视正式签名 APK（输出至 `dist/android/`，不改动版本文件） |
| `node scripts/ci-ios.cjs` | 构建无签名 iOS 模拟器 Release 验证包（输出至 `dist/ios/simulator/`） |
| `npm run brand:generate` | 生成应用品牌资源 |

### 技术栈

| 用途 | 技术 |
| --- | --- |
| 应用框架 | Expo 58、`react-native-tvos` 0.88.1（三端统一）、React 19 |
| 开发语言 | TypeScript 6，启用严格类型检查 |
| 应用入口 | Expo Router（按 `EXPO_TV` 切换触屏与电视入口） |
| 视频播放 | Expo Video（Android 源码编译并应用生命周期与常亮补丁） |
| 本地数据 | Expo SQLite |
| 文件导入与处理 | Expo Document Picker、Expo File System |
| 横屏与亮度控制 | Expo Screen Orientation、Expo Brightness |

## 界面语言与国际化

支持简体中文和英文，可在「设置 → 界面语言」选择「跟随系统」、简体中文或 English。默认跟随系统：中文语言环境使用简体中文，其余语言暂回退为英文。切回前台时会重新读取系统语言；手动选择不会改变频道语言或地区筛选。

- 语言选择保存在设备本地；保存失败时保持原语言。切换界面语言不会重新挂载播放器或修改节目来源、频道标识与收藏。
- 频道名称、来源名称和自定义分组保留原文。内置分类、画质、国家/地区与语言名称仅在显示时翻译。
- 历史中文分类值继续作为稳定内部标识使用；解析、SQL 筛选与备份保持兼容，不随界面语言改写。
- 日期、数字与菜单排序跟随界面语言。英文国家和语言名称提供静态回退，兼容缺少 `Intl.DisplayNames` 数据的运行时。
- 语言偏好不包含在资料备份中，恢复备份或清除所有数据后回到「跟随系统」。

开发时使用 `src/i18n/core.ts` 的 `t()`，英文资源位于 `src/i18n/en.ts`，以中文源文案为键。动态提示以完整句子配合占位符处理，数量文案同时维护英文单复数；不要翻译用户输入后再参与身份判断或 SQL 查询。模块级文案常量在渲染时翻译，避免切换语言后残留旧语言。

原生桌面名称由 `locales/` 和 Expo `locales` 配置维护，跟随操作系统语言，需重新生成并构建原生工程才会生效；应用内语言选项仅控制应用界面。当前尚未提供繁体中文、其他语言或 RTL 界面。

运行 `npm test` 可检查资源占位符、语言回退与保存失败、分类兼容、相对日期及资料备份回归。Android/iOS 上的系统弹窗、画中画和大字体布局仍应通过真机验证。

## 打包与安装

### Android APK

构建测试 APK：

```bash
npm run release:test
```

此命令用于生成测试安装包，并非单元测试。它不要求配置正式密钥，也不会自动升版；已有签名配置时使用该密钥，否则使用调试密钥。

首次正式打包前，由开发者本人创建并妥善保管签名密钥：

```bash
bash scripts/create-release-keystore.sh
```

脚本默认将密钥保存在仓库外的 `~/.jingkan/`，将签名配置写入 `~/.gradle/gradle.properties`。也可通过以下环境变量提供配置：

```text
JINGKAN_UPLOAD_STORE_FILE
JINGKAN_UPLOAD_STORE_PASSWORD
JINGKAN_UPLOAD_KEY_ALIAS
JINGKAN_UPLOAD_KEY_PASSWORD
```

在已提交且干净的工作区，推荐使用统一构建入口（不修改工作区版本文件，输出位于 `dist/android/`）：

```bash
node scripts/ci-android.cjs phone
node scripts/ci-android.cjs tv
```

也可以使用传统候选发布脚本（输出位于 `release/`，附带第三方许可证清单）：

```bash
npm run release:check
npm run release:build
```

> **版本文件说明**：项目现通过 `version-policy.json` 与 `scripts/auto-version.cjs` 按 `main` 分支提交计数自动计算三端发布版本号，单测要求仓库中 `app.json`、`package.json`、`package-lock.json` 的静态版本与 `version-policy.json` 基准保持一致。运行 `npm run release:build` 取用产物后，请执行 `git checkout -- app.json package.json package-lock.json` 还原本地升版改动（除非同步更新 `version-policy.json` 基准）。

当前发布脚本生成 **arm64-v8a APK**，产物位于 `release/`，附带 SHA-256 校验和、签名信息、构建信息及第三方依赖说明。签名密钥和密码应独立备份，同一应用后续覆盖升级需要使用相同签名。

### iOS 真机

日常安装使用 Release 包，JavaScript 与资源会打包进应用，启动不依赖电脑上的 Metro 服务。

1. 在 Xcode 中登录自己的 Apple 账号，连接并解锁 iPhone，完成设备信任及开发者模式设置。
2. 先设置自己的签名信息：`EXPO_IOS_TEAM_ID` 为 Apple Team ID，`EXPO_IOS_BUNDLE_IDENTIFIER` 为唯一的 iOS Bundle Identifier。也可在 Xcode 中选择团队并手动调整签名配置；不要把别人的 Team ID 或个人 Bundle ID 提交进仓库。
3. 同步原生配置并运行：

```bash
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npx expo prebuild --platform ios
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npm run ios:device
```

也可以在 Xcode 中打开生成的 `ios/TV.xcworkspace`，选择签名团队和目标设备，将 Scheme 的 Run → Build Configuration 设为 Release 后运行。仓库中的 `release:*` 脚本仅用于 Android，iOS 签名与分发通过 Xcode 处理。

需要热更新调试时，使用 `npm run ios -- --device`。Debug 包不内置 JavaScript，需保持 `npm start` 运行，确保 iPhone 与电脑处于可互通的局域网，并允许应用访问本地网络。出现 `No script URL provided` 时，先检查 Metro 是否运行及手机能否访问电脑的 8081 端口；需要脱离电脑运行时，重新安装 Release 包。

## 本地资料与隐私

- 来源、完整地址（可能包含访问令牌）、频道、收藏、最近播放和偏好保存在设备本地，不要求登录账号。最近播放最多保留 100 个频道，可在最近页管理。
- 播放、导入、地址检测、台标加载和语言补全会访问相应外部服务器，服务器可能收到 IP 地址与请求信息。
- 地区识别参考系统地区、语言和时区，不通过 IP 查询或 GPS 定位。
- 节目来源联网、频道台标均有独立设置；台标和语言补全会访问对应的外部服务。
- JSON 备份包含来源、频道、收藏及部分偏好，不包含最近播放和联网、台标等许可。恢复备份会替换当前资料，并重置相关许可。
- 备份文件未加密，可能包含完整来源地址和令牌，请妥善保存。
- 备份和恢复会将无效的可选台标地址置空，保留对应频道与收藏。
- 当前备份导出依赖 Android 系统目录访问接口，iOS 尚未接入导出流程。
- 清除所有数据不会删除原始节目单文件或此前导出的备份文件。

## 代码结构

```text
app/                  Expo Router 入口与应用布局
apps/web/             独立的 Vite 前端与 Express 代理服务
assets/               手机与电视应用图标及品牌资源
plugins/              原生配置插件：隐私、品牌、签名、应用内更新、电视横屏与音量
scripts/              资源生成、Android 视频补丁、自动版本与三端构建发布脚本
version-policy.json   三端自动版本号基准配置
src/
├── App.tsx           手机端应用状态与功能组合
├── theme.ts          颜色、字号、间距等共享样式
├── components/       通用界面组件
├── data/             SQLite、数据仓库、批量线路读取、导入与备份
├── domain/           节目单解析、频道标识、可用性缓存与地址校验
├── features/         频道、播放器、电视端（tv）、应用内更新（update）、来源与设置
└── lib/              任务取消、流读取等工具
```

## 参与开发

提交改动前运行 `npm run check`。提交说明采用 `feat:`、`fix:`、`docs:` 等前缀，使用中文描述一个独立改动。

反馈问题时，请附上设备型号、系统版本、应用版本、复现步骤及必要截图。涉及节目源时，请先移除链接中的私人令牌或账号信息。
