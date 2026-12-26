# 静看 TV Web

Web 版使用 React、Vite、`hls.js` 和 Express。Express 同时提供网页以及节目单导入、线路检测和流媒体代理接口。

- **播放与代理兼容性**：支持标准 `.m3u8` 及无扩展名的动态 HLS 直播地址；服务端代理会嗅探 `#EXTM3U` 头部并自动将嵌套分片、子清单与密钥地址重写至同源代理，解决浏览器混合内容（Mixed Content）与跨域（CORS）拦截。前端对直播流时间戳跳变（`MEDIA_ERROR`）具备自动恢复能力，并对非 HLS 的渐进式媒体流自动回退原生 `<video>`。
- **浏览器限制说明**：Web 端依赖浏览器 MSE / 原生解码能力，暂不支持裸 `.ts` / `.flv` 持续流，且 H.265（HEVC）或 AC-3 / MP2 广播音轨取决于当前浏览器与操作系统硬件解码支持。

## 本地开发

在仓库根目录执行以下命令。需要 Node.js 24.13.0 或更高版本。

```bash
cd apps/web
npm ci
npm run dev
```

浏览器打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。可用 `PORT=3100 npm run dev` 更换端口。

## 生产运行

在 `apps/web` 目录安装依赖后执行以下命令。

```bash
npm run build
npm start
```

构建生成 `dist/` 和 `server.js`。在另一台机器上运行时，放在同一目录并带上 `package.json` 和 `package-lock.json`，执行 `npm ci --omit=dev` 和 `npm start`。用 `HOST` 和 `PORT` 设置监听地址与端口，默认值为 `127.0.0.1` 和 `3000`。

监听非本机地址时，通过环境变量 `JINGKAN_WEB_PASSWORD` 配置访问密码，登录用户名为 `jingkan`。如果通过反向代理公开本机端口，也应设置密码，并在反向代理启用 HTTPS。开启认证时，服务端同时限制 API 并发及请求速率。GitHub Pages 静态预览无需此配置。

**局域网与本机节目源**：默认监听本机（`127.0.0.1`）时，服务端允许用户在「设置 → 联网与隐私 → 允许本机和局域网地址」中手动开启后导入、检测和代理播放局域网 / 本机（RFC1918、`100.64.0.0/10`、`127.0.0.0/8`、`198.18.0.0/15` 代理 Fake-IP、`::1`、ULA、`*.local` 等，仍禁止受限非 HTTP 端口及 `169.254.0.0/16`）HTTP/HTTPS 节目单与线路；监听非本机地址时服务端默认关闭此能力，如需在 NAS / Docker 局域网部署中使用，可显式设置 `JINGKAN_ALLOW_PRIVATE_NETWORK=1`（同时配合 `JINGKAN_WEB_PASSWORD`）。

容器或负载均衡的存活探针可直接读取 `GET /api/health`，无需登录。此接口只返回 `{"ok":true}`。

节目来源、收藏和播放偏好保存在当前浏览器。换浏览器或端口后，可通过 Web 设置里的备份功能迁移数据。

## 检查

```bash
npm run lint
npm test
```

GitHub Actions 的 Web 工作流在 Web 目录有改动时构建，也支持手动运行。Android 与 iOS 使用原生工作流构建和发布，合入 `main` 会按原有规则触发。

在仓库根目录也可以通过 `npm --prefix apps/web run build` 单独构建 Web。

## GitHub Pages 预览

`npm run build:pages` 生成适配 `/jingkan-releases/` 路径的静态文件，输出到 `dist-pages/`。预览支持本地节目单、频道管理及浏览器可直连的 HTTPS 流。导入远程节目单链接、线路检测与播放代理通过完整 Web 服务使用。

Web 工作流在 `main` 上通过检查后，使用 `JINGKAN_RELEASES_TOKEN` 将静态文件发布到下载仓的 `gh-pages` 分支。下载仓的 Pages 发布源为 `gh-pages` 分支根目录。[打开在线预览](https://suijiafeng.github.io/jingkan-releases/)
