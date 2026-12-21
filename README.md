<p align="center">
  <img src="./assets/icon.png" width="96" height="96" alt="静看 TV 图标" />
</p>

<h1 align="center">静看 TV</h1>

<p align="center">播放你自己添加的节目单。</p>
<p align="center">Android 手机 · iOS · Android TV · Web</p>

> **三端共用一份代码**：手机与电视分别保留触屏和遥控界面，共用频道库、节目单解析与播放底层。电视版见 [Android TV 说明](./README.android-tv.md)，本地及 GitHub Actions 打包见 [统一构建说明](./BUILDING.md)。

**Web 版**位于 `apps/web`，使用独立的 npm 依赖、开发服务和构建流程。[Web 运行说明](./apps/web/README.md)

**下载安装包：[公开下载与版本记录](https://github.com/suijiafeng/jingkan-releases/releases)。** 手机选择名称含 `phone` 的 APK，电视选择名称含 `tv` 的 APK；iOS `.app.zip` 仅供 Mac 上的模拟器使用，不能安装到 iPhone。新版 Android 应用也可在设置中检查更新。

静看 TV 是一款面向 Android 和 iOS 的 IPTV 播放器，支持从链接或文件导入节目单，提供频道筛选、收藏、多线路切换和横屏播放。节目来源、频道、收藏、最近播放与偏好保存在本机，无需注册账号。

**应用不内置节目来源。** 请自行添加可信且有权使用的节目单。

[功能特色](#功能特色) · [快速使用](#快速使用) · [节目单格式](#节目单格式) · [开发运行](#开发运行) · [打包与安装](#打包与安装) · [代码结构](#代码结构)

## 功能特色

| 功能 | 说明 |
| --- | --- |
| 节目单导入 | 支持远程链接和本地 M3U / TXT 文件，兼容 UTF-8、GBK 编码，预览后保存 |
| 频道浏览 | 按名称搜索，按分类筛选。启用多个播放源时可切换来源 |
| 收藏与最近播放 | 点按顶部标签或在列表中左右滑动，切换「频道」「收藏」「最近」。各页分别保留搜索词 |
| 多线路播放 | 同一播放地址只显示一次，优先尝试最近成功播放的可用线路。有备用线路时起播等待 15 秒，最后一条线路等待 45 秒。播放中连续卡顿 30 秒会尝试换线，也可手动选择线路 |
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

联网操作需要应用内授权。频道台标默认关闭，可在「设置」中单独开启。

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
- 网络地址仅接受 HTTP / HTTPS，不接受包含用户名密码或使用受限端口的地址。本机和局域网地址默认关闭，可在「设置 → 来源网络访问」中单独允许。
- 手机添加已有订阅地址时会保留输入，可直接改地址或选择编辑已有来源。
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
npx expo prebuild --platform ios --clean --no-install --skip-dependency-update react,react-native
pod install --project-directory=ios
npm run ios
```

真机签名安装、预编译依赖缓存及常见报错排查见下方 [iOS 打包与安装](#ios-打包与安装)。`android/` 和 `ios/` 为生成目录（已在 `.gitignore` 中忽略），原生配置统一通过 `app.json`、`app.config.js` 与 `plugins/` 维护。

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

手机版支持简体中文、繁體中文、English、Español、Français 和 Русский，可在「设置 → 界面语言」切换。默认跟随系统。系统指定繁体中文，或使用台湾、香港、澳门的中文区域设置时，界面显示繁体中文。明确指定简体时优先使用简体，其他中文环境使用简体。系统偏好的语言均不受支持时使用英文。回到前台时会重新读取系统语言。

- 语言选择保存在设备本地；保存失败时保持原语言。切换界面语言不会重新挂载播放器或修改节目来源、频道标识与收藏。
- 频道名称、来源名称和自定义分组保留原文。内置分类、画质、国家/地区与语言名称仅在显示时翻译。
- 历史中文分类值继续作为稳定内部标识使用；解析、SQL 筛选与备份保持兼容，不随界面语言改写。
- 日期、数字与菜单排序跟随界面语言。各语言包提供离线国家和语言名称，兼容缺少 `Intl.DisplayNames` 数据的运行时。
- 资料备份会保存界面语言。恢复未记录语言的旧备份或清除所有数据后，界面语言回到「跟随系统」。

新增手机版语言时，在 `src/i18n/catalog.ts` 按 BCP 47 标签注册语言包，填写语言自称与完整译文。可附上国家和语言名称表，供缺少 `Intl.DisplayNames` 的设备离线显示。常见的地区标签会逐级匹配，例如 `fr-CA` 可以使用已注册的 `fr`。需要指定文字或地区映射时，可在语言包里声明别名。系统有多项语言偏好时，依序选用第一种受支持的语言，全部不匹配时使用英文。

界面使用稳定的语义键，例如 `t("playlist.check.stopAndSave")`。在 `src/i18n/zhHans.ts` 定义键与参数，并在各语言包填写完整译句。业务代码通过命名参数传入动态内容，例如 `t("playlist.import.channelCount", { count: 2 })`。数量文案以 `count` 为计数，默认译文对应 `other`，语言包可按需提供 `one`、`few`、`many` 等变体。在缺少 `Intl.PluralRules` 的设备上，通过该语言包的 `pluralFallback` 选择变体。

在 `locales/<语言标签>.json` 填写 Android 和 iOS 的桌面名称，Expo 构建时会收集这些文件。运行 `node --test tests/i18n.test.cjs` 可检查各语言的译文、占位符和原生资源是否齐全。桌面名称跟随系统语言，原生资源变更需要重新构建 App。

运行 `npm test` 可检查资源占位符、语言回退与保存失败、分类兼容、相对日期及资料备份回归。Android/iOS 上的系统弹窗、画中画和大字体布局仍应通过真机验证。

## 打包与安装

### Android 打包与安装

#### 1. 前置条件

- **Node.js 与依赖**：Node.js **>= 24.13.0**（与 `.nvmrc` 一致），在项目根目录执行 `npm ci`（会自动安装三端统一的 `react-native-tvos@0.88.1-0`，并通过 `postinstall` 执行 `scripts/patch-android-video.cjs` 应用播放器常亮与生命周期补丁）。
- **Java 与 Android 工具链**：JDK 21（推荐 Android Studio 自带 JBR 或 Temurin 21），安装 Android SDK Platform 37、Build-Tools 37.0.0、NDK 27.1.12297006、CMake 3.22.1，并配置好 `ANDROID_HOME` 环境变量。
- **正式签名密钥**（仅正式包需要，测试包可跳过）：首次打包前由开发者创建并独立备份 keystore，后续同包名覆盖升级与开启应用内更新都必须沿用同一套签名：

```bash
bash scripts/create-release-keystore.sh
```

脚本默认将密钥保存在仓库外的 `~/.jingkan/`，并将配置写入 `~/.gradle/gradle.properties`；也可通过环境变量传入：

```text
JINGKAN_UPLOAD_STORE_FILE
JINGKAN_UPLOAD_STORE_PASSWORD
JINGKAN_UPLOAD_KEY_ALIAS
JINGKAN_UPLOAD_KEY_PASSWORD
```

- **真机安装准备**：直接传 APK 到手机/电视允许安装未知来源即可；若使用 ADB 命令行安装，需在设备「设置 → 开发者选项」中开启「USB 调试」（电视端开启网络 ADB）。

#### 2. 打包与安装过程

1. **快速构建测试包**（无需配置正式密钥，不会递增版本号；有正式密钥则用正式密钥，否则回退调试签名）：

```bash
npm run release:test
```

2. **构建正式签名包（推荐统一入口）**：要求工作区干净，不改动仓库版本文件，自动校验签名证书、包名、权限、ABI 与离线 JS，产物输出至 `dist/android/phone/` 或 `dist/android/tv/`：

```bash
node scripts/ci-android.cjs phone
node scripts/ci-android.cjs tv
```

3. **传统候选发布脚本**（生成手机端 **arm64-v8a** 正式包至 `release/`，附带 SHA-256、签名信息与第三方许可证清单）：

```bash
npm run release:check
npm run release:build
```

> **版本文件还原说明**：项目通过 `version-policy.json` 与 `scripts/auto-version.cjs` 按 `main` 分支提交数自动计算发布版本，单测要求 `app.json`、`package.json`、`package-lock.json` 与 `version-policy.json` 静态基准一致。执行 `npm run release:build` 取走产物后，请运行 `git checkout -- app.json package.json package-lock.json` 还原本地升版改动。

4. **安装到真机**：将生成的 `.apk` 传到手机点击安装，或连接设备执行：

```bash
# 手机 USB 直装（覆盖安装保留数据）
adb install -r <生成的手机APK路径>

# Android TV 局域网安装
adb connect <电视IP>:5555
adb install -r <生成的电视APK路径>
```

#### 3. 常见异常处理（Android）

- **类型检查报 `TS2305: Module '"react-native"' has no exported member 'TVFocusGuideView'`**（或切分支后原生代码异常）：本地 `node_modules` 残留了旧依赖或未执行视频补丁，重新运行 `npm ci` 即可修复。
- **`release:check` / `release:build` 报工作区存在已暂存改动或版本单测失败**：打包前确保 `git status` 无暂存文件；若之前跑过 `release:build` 留下了版本改动，先执行 `git checkout -- app.json package.json package-lock.json`。
- **APK 权限审计报错（`APK 出现未审阅权限`）**：正式构建脚本会严格白名单校验 `AndroidManifest` 权限，新增原生模块引入非预期权限时会被拦截，需排查插件配置或更新 `scripts/release.mjs` 审阅列表。
- **手机安装报签名冲突（`INSTALL_FAILED_UPDATE_INCOMPATIBLE`）**：手机上已安装的旧版与当前 APK 使用了不同签名密钥（例如之前装过调试包，现在装正式包）；先在应用内备份数据（或记录来源链接），卸载旧版后再安装新版，后续固定同一正式密钥即可直接覆盖升级。
- **Gradle 报 JDK 版本不兼容或找不到 SDK**：检查 `java -version` 是否为 21，并确认 `ANDROID_HOME` 指向包含 `platforms/android-37` 与对应 NDK 的 SDK 目录。

---

### iOS 打包与安装

日常安装到 iPhone / iPad 真机建议使用 **Release** 配置：JavaScript 与资源会离线打包进应用内，拔掉数据线、关闭电脑后仍可独立运行（仓库中的 `release:*` 脚本仅用于 Android，iOS 签名与安装通过 Xcode 工具链处理）。

#### 1. 前置条件

- **系统与基础工具**：macOS 系统、Node.js **>= 24.13.0**（已执行 `npm ci`）、完整版 **Xcode**（安装后执行 `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`，首次打开同意协议并安装 iOS Platform SDK）以及 **CocoaPods**（`brew install cocoapods`）。
- **目标环境变量**：确认未开启电视模式（默认不设或 `EXPO_TV=0`），确保使用手机端入口与配置。
- **真机额外准备**（仅装真机需要，模拟器无需签名）：
  1. 准备一个 Apple ID（普通免费个人账号即可自签，有效期 7 天；付费开发者账号有效期 1 年）；
  2. 用数据线将 iPhone 连接至 Mac，在手机弹窗点击「信任此电脑」并输入锁屏密码；
  3. iOS 16 及以上需开启开发者模式：前往 iPhone **设置 → 隐私与安全性 → 开发者模式** 打开并按提示重启手机。

#### 2. 打包与安装过程

##### 第一步：生成原生工程并安装 CocoaPods 依赖

```bash
npx expo prebuild --platform ios --clean --no-install --skip-dependency-update react,react-native
pod install --project-directory=ios
```

##### 第二步（场景 A）：模拟器运行与无签名验证包

- **启动模拟器开发调试**：执行 `npm run ios`。
- **构建无签名模拟器 Release 验证包**：执行 `node scripts/ci-ios.cjs`，产物输出至 `dist/ios/simulator/`（仅供 Mac 上的 Xcode 模拟器使用，**不能安装到真机 iPhone**）。

##### 第二步（场景 B）：安装到 iPhone / iPad 真机（方式一：Xcode 图形界面，推荐新手）

1. 打开 CocoaPods 生成的工作区（注意后缀是 `.xcworkspace`）：

```bash
open ios/TV.xcworkspace
```

2. 在 Xcode 左侧选中最顶层的 `TV` 工程 → 切换到 **Signing & Capabilities**：
   - 勾选 **Automatically manage signing**；
   - 在 **Team** 下拉框点击 `Add an Account...` 登录你的 Apple ID 并选中个人团队；
   - 将 **Bundle Identifier** 改为全局唯一名称（例如 `com.yourname.jingkan`，免费账号不能复用他人已注册的标识；不要把个人签名改动提交进仓库）。
3. 切换为脱离电脑独立运行的 Release 模式：点击 Xcode 顶部工具栏 `TV` → **Edit Scheme... → Run → Info → Build Configuration**，将 `Debug` 改为 **`Release`**。
4. 在顶部设备栏选择你的真机 iPhone，点击左上角 **▶（Run）** 编译并安装到手机（免费账号 7 天到期后重新连线点一次 ▶ 覆盖即可，只要不卸载应用，频道与收藏数据都会保留）。

##### 第二步（场景 B）：安装到 iPhone / iPad 真机（方式二：命令行一键安装）

若已在 Xcode 登录账号并知晓自己的 10 位 `Team ID`，可通过环境变量将签名信息传给 `app.config.js`（无需手改仓库文件）并直接构建安装 Release 包：

```bash
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npx expo prebuild --platform ios --no-install --skip-dependency-update react,react-native
pod install --project-directory=ios
EXPO_IOS_TEAM_ID="<Your Team ID>" \
EXPO_IOS_BUNDLE_IDENTIFIER="com.yourname.jingkan" \
npm run ios:device
```

需要联机热更新调试时，改用 `npm run ios -- --device` 并保持电脑端 `npm start` 运行。

#### 3. 常见异常处理（iOS）

- **执行 `pod install` 报 `[!] No 'Podfile' found in the project directory.`**：`Podfile` 位于生成的 `ios/` 子目录内，不能直接在项目根目录裸跑 `pod install`；若尚未生成 `ios/` 请先运行 `expo prebuild`，再执行 `pod install --project-directory=ios`（或 `cd ios && pod install`）。
- **报 `The workspace named "TV" does not contain a scheme named "TV"` 或编译找不到 Pods 模块**：本地残留了旧版不完整的 `ios/` 目录，或在 Xcode 中误打开了 `ios/TV.xcodeproj`；请重新执行带 `--clean` 的 `expo prebuild` 与 `pod install --project-directory=ios`，且在 Xcode 中始终打开 **`ios/TV.xcworkspace`**。
- **首次 `pod install` 报 `curl: (92) HTTP/2 stream 1 was not closed cleanly: PROTOCOL_ERROR`**：首次安装需从海外 Maven 仓库下载 `ReactNativeCore`、`Hermes` 等大体积预编译 `.xcframework`（下载成功后会永久缓存至 `~/Library/Caches/ReactNative`，后续秒级复用）。若当前网络在 HTTP/2 下断流，可新建临时目录写入 `.curlrc`（内容为两行：`http1.1` 与 `retry = 10`），再执行 `CURL_HOME=<该临时目录> pod install --project-directory=ios`。
- **Xcode 签名报 `cannot be registered to your development team`**：默认的 `com.jingkan.iptv` 已被占用，免费个人账号必须修改为自己独有的 `Bundle Identifier`（如 `com.yourname.jingkan`）。
- **手机点开图标提示「不受信任的开发者」**：前往 iPhone **设置 → 通用 → VPN 与设备管理**，在「开发者 App」下点击你的 Apple ID 并选择「信任」。
- **真机启动红屏提示 `No script URL provided`**：当前安装的是 Debug 包，但手机无法访问电脑上的 Metro 服务（8081 端口未启动、不在同一局域网或未授予应用「本地网络」权限）；若需脱离电脑日常使用，请按上文步骤使用 **Release** 配置重新安装。

## 本地资料与隐私

- 来源、完整地址（可能包含访问令牌）、频道、收藏、最近播放和偏好保存在设备本地，不要求登录账号。最近播放最多保留 100 个频道，可在最近页管理。
- 播放、导入、地址检测和台标加载会访问相应外部服务器，服务器可能收到 IP 地址与请求信息。
- 手机端的频道搜索不受设备地区或界面语言限制。
- 节目来源联网、频道台标均有独立设置；台标会访问对应的外部服务。
- 备份包含来源、频道、收藏及部分偏好，不包含最近播放和联网、局域网、台标等许可。即使局域网访问已关闭，也能导出和恢复含内网地址的备份。恢复会替换本机资料并重置许可，再次播放内网频道时需重新授权。
- 备份文件未加密，可能包含完整来源地址和令牌，请妥善保存。
- 备份和恢复会将无效的可选台标地址置空，保留对应频道与收藏。
- Android 通过系统目录选择器导出流式备份，较大的频道库也可导出。App 仍支持恢复旧版 JSON 备份。iOS 支持恢复备份。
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

### Android 差分更新

手机版和电视版各自按旧包版本选择更新。发布脚本会尝试为上一正式版生成直达新版的补丁，只有补丁体积不超过完整 APK 的 80% 才发布。首次安装、旧客户端、跳过版本或没有可用补丁时，仍可下载完整 APK。

应用会核对旧 APK 和补丁的校验和，并在设备内还原完整 APK。还原后的文件需要通过原有的体积、SHA-256、版本和签名检查，才能打开 Android 安装界面。在本次更新页面中，同一版本的补丁下载中断后可重试一次。再次中断、补丁已下架或还原失败时，应用会提供「下载完整安装包」选项，选中后才开始下载。现有用户通过一次完整升级获得差分能力。
