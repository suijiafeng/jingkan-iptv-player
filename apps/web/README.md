# 静看 TV Web

Web 版使用 React、Vite 和 Express。Express 同时提供网页以及节目单导入、线路检测和播放代理接口。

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

节目来源、收藏和播放偏好保存在当前浏览器。换浏览器或端口后，可通过 Web 设置里的备份功能迁移数据。

## 检查

```bash
npm run lint
npm test
```

GitHub Actions 的 Web 工作流在 Web 目录有改动时构建，也支持手动运行。Android 与 iOS 使用原生工作流构建和发布，合入 `main` 会按原有规则触发。

在仓库根目录也可以通过 `npm --prefix apps/web run build` 单独构建 Web。
