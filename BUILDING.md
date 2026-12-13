# 三端统一构建

`main` 在同一套源码中维护 Android 手机、iOS 手机和 Android TV。手机使用原有界面；`EXPO_TV=1` 仅启用电视入口、包名、图标和电视原生插件。不要按平台更换 React Native 依赖或锁文件。

## Android 本地构建

准备 Node >=24.13.0、JDK 21，以及 Android SDK platform 37、build-tools 37.0.0、NDK 27.1.12297006、CMake 3.22.1；执行 `npm ci`。这些工具版本对应当前 RN/Expo 依赖。

```sh
node scripts/ci-android.cjs phone
node scripts/ci-android.cjs tv
```

| 目标    | Expo 模式   | 应用包名                 | APK 架构                   |
| ------- | ----------- | ------------------------ | -------------------------- |
| `phone` | `EXPO_TV=0` | `com.jingkan.personal`   | `arm64-v8a`                |
| `tv`    | `EXPO_TV=1` | `com.jingkan.television` | `armeabi-v7a`、`arm64-v8a` |

入口会先验证目标和正式签名，再重新生成 `android/` 并构建 Release；两个目标应顺序构建，或使用各自的工作区。本地默认保留配置版本，不改变现有 `release:*` 命令。`main` 的 CI 开启自动补丁版本和内部构建号递增，见下文。

正式签名继续使用以下 Gradle user properties 或同名环境变量：

```text
JINGKAN_UPLOAD_STORE_FILE
JINGKAN_UPLOAD_STORE_PASSWORD
JINGKAN_UPLOAD_KEY_ALIAS
JINGKAN_UPLOAD_KEY_PASSWORD
```

`STORE_FILE` 必须是已有密钥的绝对路径。继续使用安装旧版本时的密钥、包名和递增构建号，才能保持覆盖升级能力。不要为 CI 新建替代密钥；不要把密钥、密码或本机 `gradle.properties` 提交进仓库。

脚本传入 `-PjingkanRequireReleaseKey=true`，缺失正式签名会失败。它会校验 APK 签名、证书与配置密钥一致、包名、版本、ABI、手机/电视启动入口及离线 JavaScript。输出位于 `dist/android/phone/` 或 `dist/android/tv/`，包含带目标/版本/构建号/架构的 APK、`.sha256` 和 `BUILD_INFO.json`；构建信息只包含公开证书摘要与产物元数据。

## GitHub Actions

[Android phone and TV](.github/workflows/android-build.yml) 在推送到 `main` 或 `unified-platforms` 时默认只执行 TypeScript、ESLint 和测试。仅修改 Markdown、`docs/`、`apps/web/`、Web 或 iOS 工作流时，仍跳过 Android 流程。需要为这些提交打包时，请手动运行。

需要 APK 时，在本次推送最后一条提交的标题开头放一个标记。也可在 Actions → **Android phone and TV** → **Run workflow** 选择目标。手动运行只使用所选目标，默认 `all`（在 `main` 会正式发布），不读取提交标记。

| 提交标题前缀 | 手动目标 | 检查通过后 |
| --- | --- | --- |
| 无 | — | 不打包 |
| `[build-phone]` | `phone` | 仅手机 APK |
| `[build-tv]` | `tv` | 仅 TV APK |
| `[build-all]` | `all` | 两个 APK，`main` 成功后自动发布，其他分支仅打包 |
| `[release]` | `release` | 仅限 `main`，两个 APK 均成功后触发正式发布 |

例如 `[build-phone] 调整来源设置` 只打手机包。一次推送多个提交时，之前提交的标记不生效。后续普通推送不会取消已请求的打包。相同分支、提交和目标的构建串行执行，已有成功运行且对应 APK 仍在保留期时跳过重复打包。发布期间若有普通推送，自动发布仍可将比现有 Latest 更新的提交设为最新版本，不回退至旧提交。

手机与电视各自在隔离的任务中构建，复用 npm 和 Gradle 依赖缓存。签名 APK 和校验文件在对应运行的 Artifacts 中保留 14 天。缓存键使用 Expo 原生工程生成前已存在的依赖锁文件、应用配置和插件文件。

仓库 Secrets 需要设置以下四项，值来自**已有正式签名**：

| Secret                           | 内容                             |
| -------------------------------- | -------------------------------- |
| `JINGKAN_UPLOAD_KEYSTORE_BASE64` | 现有 keystore 文件的 Base64 内容 |
| `JINGKAN_UPLOAD_STORE_PASSWORD`  | keystore 密码                    |
| `JINGKAN_UPLOAD_KEY_ALIAS`       | 原签名 alias                     |
| `JINGKAN_UPLOAD_KEY_PASSWORD`    | 原签名私钥密码                   |

工作流只把密钥还原到 `RUNNER_TEMP`，由签名 helper 设置本次 job 的 `JINGKAN_UPLOAD_STORE_FILE`，结束时清理。缺任何 Secret 都会明确失败，不会退回调试签名。密钥不会进入构建 artifact。初次迁移后，应将 `BUILD_INFO.json` 中的公开证书摘要与旧安装包核对一次。

Actions 使用其官方仓库的稳定 release，并固定完整 commit SHA：[checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1)、[setup-node v7.1.0](https://github.com/actions/setup-node/releases/tag/v7.1.0)、[setup-java v6.3.0](https://github.com/actions/setup-java/releases/tag/v6.3.0)、[upload-artifact v7.0.2](https://github.com/actions/upload-artifact/releases/tag/v7.0.2)。

工作流尚未进入默认分支时，GitHub 网页可能不展示手动运行按钮；首次可通过推送此分支触发。默认分支包含该 workflow 后，可在 Actions 页面选择相应 ref 手动运行。

## 自动版本号

`version-policy.json` 保存基准提交与三个平台的基准版本。`main` 构建设置 `JINGKAN_AUTO_VERSION=1`，依据相对基准新增的 first-parent 提交数，同时增加补丁版本与 Android `versionCode` / iOS `buildNumber`。当 `startsAfterBase` 为 `true` 时，`baseCommit` 填升版前的提交。紧接它的第一条提交生成 2.1.0，手机、电视与 iOS 内部编号分别为 76、84、74，后一条提交生成 2.1.1。

相同源码提交重跑仍是相同版本，Android 和 iOS 的独立工作流也得到相同增量。只检查或构建失败的提交可能留下编号空缺；不会回写版本提交或产生构建循环。不要重写基准之后的 `main` 历史；工作流使用 `fetch-depth: 0`，浅克隆或找不到基准会明确失败。

`node scripts/auto-version.cjs` 可只读预览当前提交版本。本地需要应用同样版本时，给构建命令设置 `JINGKAN_AUTO_VERSION=1`。调整主/次版本时，应更新版本策略的基准版本、基准提交和内部编号，并确保新编号高于已发布版本。注意 `npm run release:build` 会在工作区临时递增 `app.json`、`package.json`、`package-lock.json`；取用产物后应还原这三个文件，保持与 `version-policy.json` 基准一致。

## Releases 下载与自动发布

[Publish Android release](.github/workflows/publish-release.yml) 由 `main` 的 `all` 或 `release` 双端任务在同一工作流中调用，不再为每次检查单独启动。自动发布核对触发运行的 ID 和两项签名任务的结果。只有同一次构建的手机和电视签名 APK 都成功，且产物信息、签名证书摘要和 SHA-256 均通过校验，才发布。iOS 模拟器独立按需构建，不阻塞 Android。

每次发布使用独立的 `builds-<完整提交 SHA>` 标签，同一个 Release 中包含：

- Android 手机签名 APK。
- Android TV 签名 APK。
- 两个平台各自的构建信息、汇总发布信息和 `SHA256SUMS` 校验文件。

打开公开下载仓库的 [Releases](https://github.com/suijiafeng/jingkan-releases/releases)，在对应版本的 Assets 中直接下载适合设备的文件。源码仓库保持私有，公开仓库仅保存下载说明、安装包和公开构建元数据。公开标签指向下载仓库自己的说明文件提交，私有源码的提交编号仅记录在发布信息中，不会推送源码到公开仓库。

Release 附件不受 Actions 的 14 天 artifact 保留期限影响。手机与电视分别保留自己的版本系列，同一发布的两个 APK 来自相同源码提交。每个 Release 还包括 `update-manifest.json`，应用无需 GitHub 登录即可读取当前版本和下载信息。

可在 Actions → **Publish Android release** → **Run workflow** 中选择 `main` 手动运行。`commit` 留空表示当前 `main`；填入完整提交 SHA 可为历史 `main` 提交补发，须确保最近一次实际双端构建的两个签名任务成功且原 Artifacts 尚未过期。即使仅发布步骤失败，也可以复用这两个安装包。无可用构建或构建尚未结束时补发会报错。单端和仅检查的运行不会覆盖双端构建，也不能拼成一次发布。对旧的三端合并发布进行历史验证或重试时，手动选择 `include_legacy_ios`，严格使用原来的发布范围。分支或 fork 的构建不能用于发布。

发布器使用 Python 3 标准库，无新增 npm 依赖。源仓库的 GitHub 自带 token 仅用于读取构建；跨仓发布凭据保存在私有源码仓库的加密 Secret `JINGKAN_RELEASES_TOKEN`，仅发布步骤使用，应用中不包含 token。更换发布凭据时，目标仓库需要 Contents 写权限。

它先验证所有文件，再创建草稿并上传，全部核验成功后才公开；失败保留草稿供重试，重跑不会覆盖已经发布的安装包，也不会把历史补发设为最新版本。

## 应用内检查更新

手机端在「设置 → 版本更新」中自动检查更新（应用与隐私说明独立位于「设置 → 关于静看 TV」），电视端在「设置 → 关于」页自动检查更新；页面精简展示当前版本、内联包体积、下载进度、安装操作及非空更新说明。默认地址是公开下载仓库最新 Release 的 `update-manifest.json`；`JINGKAN_UPDATE_ENDPOINT` 可覆盖地址，显式空串关闭检查。Android 按实际安装的 `versionCode`、平台与设备兼容性判断升级，支持下载进度、取消、重试；安装前核对 APK 大小、SHA-256、真实包名、版本号及当前安装签名，再交给系统确认。首次未知来源授权返回后，需要用户再次点击安装，不会静默安装。

iOS 暂未接入 TestFlight/App Store 分发，应用中明确说明渠道未开放，不显示下载 IPA 的按钮。

## iOS 与兼容性

手机来源编辑支持按本来源的逻辑频道选择显示，默认全选；同组备用线路一起选择，其他来源独立。选择保存于 schema 10 的 `source_hidden_groups`，不改写频道身份、收藏或观看记录，旧数据升级后保持全选。刷新保留旧选择及暂时消失频道的隐藏记录，新频道默认显示；备份新增可选 `hiddenSourceGroups` 字段，旧 v1 备份仍可恢复。手机和电视点击来源进入频道管理。链接来源可先预览新节目单并检测全部地址（包含隐藏项），本地文件可检测已导入内容。保存时统一应用预览清单、频道选择和最新检测结果。schema 11 区分明确失败和未确认状态，近期确认失败且没有可尝试的备用线路时才会跳过换台。观看列表、筛选、搜索和备用播放统一排除隐藏线路。

iOS 应明确使用 `EXPO_TV=0`，沿用现有 Team ID 和 Bundle Identifier。本地安装 CocoaPods 依赖时需指定 `pod install --project-directory=ios`，在 Xcode 中打开 `ios/TV.xcworkspace`；完整的 Android / iOS 本地打包前置条件、流程与异常排查见 [README 打包与安装说明](./README.md#打包与安装)。无签名模拟器 Release `.app` 可用于 CI 编译验证和模拟器运行，不能当作可安装到 iPhone 的 IPA。

[iOS simulator workflow](.github/workflows/ios-build.yml) 只在 Actions 手动运行；产物在对应 Actions 页面下载，不进入 Android Release。共享 TypeScript、lint 和回归测试由 Android 工作流的 Linux 检查任务执行，不在 macOS 上重复跑。本地入口为 `node scripts/ci-ios.cjs`。产物位于 `dist/ios/simulator/`，包括明确标注 simulator 的 `.app.zip`、`SHA256SUMS` 和 `BUILD_INFO.json`。

签名 IPA 需要 macOS/Xcode、现有 Apple 开发团队、匹配的签名证书与 provisioning profile，以及对应分发方式。证书、密码和描述文件应使用 GitHub Secrets，按 [GitHub 官方 Xcode 签名流程](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)导入临时 keychain，并在结束时清理。配置 Apple 凭据前，不应生成或标注“可安装 IPA”。

单一 `react-native-tvos` 依赖支持手机和电视目标，见 [Expo 官方 TV 指南](https://docs.expo.dev/guides/building-for-tv/)。切换构建目标不会替代手机和 iOS 的原生回归验证；重点检查触摸、播放切台、暂停与前后台、横竖屏、画中画和已有数据升级。原项目 iOS 尚未支持备份导出，这一限制与电视目标无关。
