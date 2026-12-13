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

### 普通推送

[Android checks](.github/workflows/android-checks.yml) 处理推送到 `main` 和 `unified-platforms` 的提交。普通推送只运行共享检查，包括 TypeScript、ESLint、应用测试及构建发布脚本的离线测试。任务列表中不会出现签名和发布。仅改动 Markdown、`docs/`、`apps/web/`、Web 或 iOS 工作流时，跳过 Android 流程。如需打包可手动运行。

### 打包和发布

打开 Actions → [Android phone and TV](.github/workflows/android-build.yml) → **Run workflow**，确认分支，选择目标，手动构建时留空 `expected_sha`。默认目标为 `all`。**选择 `main` 会正式发布所选 APK。** 其他分支只打包。

也可以在本次推送最后一条提交的正文里单独写一行构建标记。标题保持 Conventional Commits 格式，标题里的旧前缀、行内引用和之前提交的标记均不会触发打包。多个不同标记会使请求失败，避免误发。

| 构建目标 | 提交正文独立行 | 手动选择 |
| --- | --- | --- |
| 仅手机 | `[build-phone]` | `phone` |
| 仅电视 | `[build-tv]` | `tv` |
| 手机和电视 | `[build-all]` | `all` |

例如，以下提交在推送到 `main` 时会请求手机构建和正式发布。

```text
feat(mobile): 支持停止订阅读取

[build-phone]
```

带标记的推送会请求一次独立的 **Android phone and TV** 运行，由它执行同一套检查并按目标打包。**Android checks** 的成功表示请求已发出，打包和发布结果以独立构建为准。自动请求携带原始提交号。如果分支在调度前已经前移，构建会停止，避免误发另一版代码。若请求超时，先核对 Actions 中是否已有相应运行。

后续普通推送不会取消打包。同一分支、提交和目标的构建串行执行，已有成功运行且相应安装包未过期时跳过重复打包。发布任务独立排队，防止两个目标同时修改最新版本。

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

[Publish Android release](.github/workflows/publish-release.yml) 由 `main` 上的构建自动调用。选择 `phone` 或 `tv` 只编译并发布对应端，选择 `all` 时同一次构建的两个签名任务均须成功。普通推送只检查代码。其他分支只构建。iOS 模拟器独立按需构建。

双端标签为 `builds-<完整提交 SHA>`，单端追加 `-phone` 或 `-tv`。每次发布包含新构建的签名 APK、构建信息、`RELEASE_INFO.json`、`SHA256SUMS` 和双端更新清单。单端发布要求已有完整的公开版本，检查另一端原包的签名证书摘要、包名和校验和，保留原下载链接。不要删除仍被引用的历史版本。首次发布选择 `all`。

打开公开下载仓库的 [Releases](https://github.com/suijiafeng/jingkan-releases/releases)，通过发布说明中的链接下载对应端的安装包。源码仓库保持私有，公开仓库仅保存下载说明、安装包和公开构建元数据。公开标签指向下载仓库自己的说明文件提交，私有源码的提交编号仅记录在发布信息中，不会推送源码到公开仓库。

Release 附件不受 Actions 的 14 天 artifact 保留期限影响。手机与电视分别保留自己的版本系列，只有双端同时构建时才要求两个 APK 来自相同源码提交。每个 Release 还包括 `update-manifest.json`，应用无需 GitHub 登录即可读取当前版本和下载信息。

### 发布失败后如何恢复

先看运行摘要中的构建目标、完整提交号和失败步骤。发布前会验证提交仍在 `main` 历史中。后续正常提交不会阻止在途发布。维护主分支前请先检查正在排队、构建和发布的任务，避免改写其提交历史。主分支强制推送触发检查时，运行摘要会提示检查在途任务。

| 情况 | 操作 |
| --- | --- |
| 签名成功，安装包仍有效，提交仍在 `main` 历史中 | 修复发布错误并确认版本尚未发布后，打开 [Publish Android release](.github/workflows/publish-release.yml) → **Run workflow**，选择 `main` 和原目标。填入构建的完整提交号，留空时使用当前 `main`。 |
| 主分支历史已改写、安装包已删除或过期 | 在 **Android phone and TV** 中选择当前 `main` 和原目标，清空 `expected_sha`，重新构建。重跑旧任务仍会使用旧提交。 |
| 签名任务未完成或失败 | 等待任务完成，或修复构建错误后重新构建。补发流程只接受已验证的安装包。 |

单端补发仍会核验另一端的已发布版本。分支或 fork 构建不能用于正式发布。只有推送入口的构建请求任务使用 `actions: write` 发起工作流，应用检查和打包任务不需要写权限。跨仓发布凭据保存在私有源码仓库的加密 Secret `JINGKAN_RELEASES_TOKEN`，仅发布步骤使用，应用中不包含 token。更换发布凭据时，目标仓库需要 Contents 写权限。

发布器使用 Python 3 标准库。所有文件验证通过后才创建草稿，上传并核验成功后才公开。失败时保留草稿供重试。重跑不会覆盖已发布的安装包，单端补发还会比较两端内部版本号，防止 Latest 回退。

## 应用内检查更新

手机端在「设置 → 版本更新」中自动检查更新（应用与隐私说明独立位于「设置 → 关于静看 TV」），电视端在「设置 → 关于」页自动检查更新；页面精简展示当前版本、内联包体积、下载进度、安装操作及非空更新说明。默认地址是公开下载仓库最新 Release 的 `update-manifest.json`；`JINGKAN_UPDATE_ENDPOINT` 可覆盖地址，显式空串关闭检查。Android 按实际安装的 `versionCode`、平台与设备兼容性判断升级，支持下载进度、取消、重试；安装前核对 APK 大小、SHA-256、真实包名、版本号及当前安装签名，再交给系统确认。首次未知来源授权返回后，需要用户再次点击安装，不会静默安装。

iOS 暂未接入 TestFlight/App Store 分发，应用中明确说明渠道未开放，不显示下载 IPA 的按钮。

## iOS 与兼容性

手机来源编辑支持按本来源的逻辑频道选择显示，默认全选；同组备用线路一起选择，其他来源独立。选择保存于 schema 10 的 `source_hidden_groups`，不改写频道身份、收藏或观看记录，旧数据升级后保持全选。刷新保留旧选择及暂时消失频道的隐藏记录，新频道默认显示；备份新增可选 `hiddenSourceGroups` 字段，旧 v1 备份仍可恢复。手机和电视点击来源进入频道管理。链接来源可先预览新节目单并检测全部地址（包含隐藏项），本地文件可检测已导入内容。保存时统一应用预览清单、频道选择和最新检测结果。schema 11 区分明确失败和未确认状态，近期确认失败且没有可尝试的备用线路时才会跳过换台。观看列表、筛选、搜索和备用播放统一排除隐藏线路。

iOS 应明确使用 `EXPO_TV=0`，沿用现有 Team ID 和 Bundle Identifier。本地安装 CocoaPods 依赖时需指定 `pod install --project-directory=ios`，在 Xcode 中打开 `ios/TV.xcworkspace`；完整的 Android / iOS 本地打包前置条件、流程与异常排查见 [README 打包与安装说明](./README.md#打包与安装)。无签名模拟器 Release `.app` 可用于 CI 编译验证和模拟器运行，不能当作可安装到 iPhone 的 IPA。

[iOS simulator workflow](.github/workflows/ios-build.yml) 只在 Actions 手动运行；产物在对应 Actions 页面下载，不进入 Android Release。共享 TypeScript、lint 和回归测试由 Android 工作流的 Linux 检查任务执行，不在 macOS 上重复跑。本地入口为 `node scripts/ci-ios.cjs`。产物位于 `dist/ios/simulator/`，包括明确标注 simulator 的 `.app.zip`、`SHA256SUMS` 和 `BUILD_INFO.json`。

签名 IPA 需要 macOS/Xcode、现有 Apple 开发团队、匹配的签名证书与 provisioning profile，以及对应分发方式。证书、密码和描述文件应使用 GitHub Secrets，按 [GitHub 官方 Xcode 签名流程](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)导入临时 keychain，并在结束时清理。配置 Apple 凭据前，不应生成或标注“可安装 IPA”。

单一 `react-native-tvos` 依赖支持手机和电视目标，见 [Expo 官方 TV 指南](https://docs.expo.dev/guides/building-for-tv/)。切换构建目标不会替代手机和 iOS 的原生回归验证；重点检查触摸、播放切台、暂停与前后台、横竖屏、画中画和已有数据升级。原项目 iOS 尚未支持备份导出，这一限制与电视目标无关。
