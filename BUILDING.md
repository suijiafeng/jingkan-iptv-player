# 三端统一构建

`unified-platforms` 在同一套源码中维护 Android 手机、iOS 手机和 Android TV。手机使用原有界面；`EXPO_TV=1` 仅启用电视入口、包名、图标和电视原生插件。不要按平台更换 React Native 依赖或锁文件。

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

入口会先验证目标和正式签名，再重新生成 `android/` 并构建 Release；两个目标应顺序构建，或使用各自的工作区。脚本不自动升版，不改变现有 `release:*` 命令。版本来自当前 Expo 配置；需要升版时先审查并提交相应配置，手机和电视版本可以独立管理。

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

[Android workflow](.github/workflows/android-build.yml) 在推送到 `unified-platforms` 时执行，也可手动运行。公共 TypeScript、lint、现有测试通过后，手机和电视在两个隔离的 matrix job 中分别构建，互不复用原生生成目录。产物保存在对应 workflow run 的 Artifacts 中，默认保留 14 天；该流程不自动发布 Release 或修改远程分支。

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

## iOS 与兼容性

iOS 应明确使用 `EXPO_TV=0`，沿用现有 Team ID 和 Bundle Identifier。无签名模拟器 Release `.app` 可用于 CI 编译验证和模拟器运行，不能当作可安装到 iPhone 的 IPA。

[iOS simulator workflow](.github/workflows/ios-build.yml) 可单独手动运行；本地入口为 `node scripts/ci-ios.cjs`。产物位于 `dist/ios/simulator/`，包括明确标注 simulator 的 `.app.zip`、`SHA256SUMS` 和 `BUILD_INFO.json`。

签名 IPA 需要 macOS/Xcode、现有 Apple 开发团队、匹配的签名证书与 provisioning profile，以及对应分发方式。证书、密码和描述文件应使用 GitHub Secrets，按 [GitHub 官方 Xcode 签名流程](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)导入临时 keychain，并在结束时清理。配置 Apple 凭据前，不应生成或标注“可安装 IPA”。

单一 `react-native-tvos` 依赖支持手机和电视目标，见 [Expo 官方 TV 指南](https://docs.expo.dev/guides/building-for-tv/)。切换构建目标不会替代手机和 iOS 的原生回归验证；重点检查触摸、播放切台、暂停与前后台、横竖屏、画中画和已有数据升级。原项目 iOS 尚未支持备份导出，这一限制与电视目标无关。
