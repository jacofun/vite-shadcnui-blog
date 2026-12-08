# vite-shadcnui-blog

基于 React、TypeScript、Vite 和 Tailwind CSS 构建的个人站点，包含公开笔记、婚礼纪念页、Passkey 认证、私人资源、英语学习和 Just Write。前端通过 GitHub Actions 部署到阿里云 OSS，认证、上传校验和 AI 接口由 `functions/private-auth/` 提供。

## 技术栈

- React 19 + TypeScript
- Vite 7
- Tailwind CSS 4
- shadcn/Radix UI 组件
- Framer Motion
- Embla Carousel
- vite-imagetools（AVIF/WebP/JPEG 响应式图片）
- Waline
- GitHub Actions + Aliyun OSS

## 本地开发

要求 Node.js 22 和 pnpm 10，与 CI 环境保持一致。

```bash
pnpm install
pnpm dev
```

常用命令：

```bash
pnpm lint      # ESLint 静态检查
pnpm build     # TypeScript 检查并生成 dist/
pnpm check     # lint + build，提交前推荐执行
pnpm test:client # 上传超时、重试与取消回归
npm test --prefix functions/private-auth # 后端完整测试
pnpm preview   # 本地预览生产构建
```

## 目录结构

```text
src/
├── assets/gallery/       # 婚礼图片源文件
├── components/common/    # 通用组件
├── components/hooks/     # 页面 hooks
├── components/ui/        # UI 基础组件
├── components/wedding/   # 婚礼页面业务组件
├── config/               # 页面配置
├── lib/                  # 通用工具
└── pages/                # 页面入口

public/                    # 不经过 Vite 模块处理的静态资源
.github/workflows/         # CI/CD 工作流
```

## 首页展示

首页保留一条主推荐和两条近期内容，搜索与 AI 问答从顶部搜索入口打开。私人资源中发布的公开快照与 Markdown 笔记共同参与排序；草稿和私人附件不会被首页请求。

- 默认优先选择最近带图片或视频的公开内容作为主推荐；没有媒体时使用文字排版，图片加载失败后也会回退。
- 通过 `src/config/config.ts` 的 `siteHome.featuredHref` 可固定主推荐，例如 `/notes/文章-slug` 或 `/journal/发布-id`。删除固定地址后恢复自动选择。
- Markdown 笔记可在 frontmatter 中选填 `cover` 和 `coverAlt`，封面地址支持站内绝对路径或 HTTPS。没有封面的文章无需补图。
- 图片和视频复用已有发布流程。首页没有附带演示图片，视频点击后才加载播放器。公开内容接口不可用时仍展示本地笔记。

## 图片构建

`vite-imagetools` 会在构建阶段为图库图片生成多尺寸 AVIF、WebP 和 JPEG 资源。页面通过 `<picture>` / `<source>` 让浏览器选择适合当前设备的格式和尺寸。

新增图库图片时放入：

```text
src/assets/gallery/hero/
src/assets/gallery/story/
```

## 自动部署到阿里云 OSS

工作流文件：

```text
.github/workflows/deploy-oss.yml
```

行为：

- 向 `main` 推送：执行 lint、build，并部署 `dist/` 到 OSS。
- 针对 `main` 的 Pull Request：只执行 lint 和 build，不读取部署密钥，也不部署。
- 支持在 Actions 页面手动触发部署。

Repository Secrets：

```text
ALIYUN_OSS_ACCESS_KEY_ID
ALIYUN_OSS_ACCESS_KEY_SECRET
```

Repository Variables：

```text
ALIYUN_OSS_REGION
ALIYUN_OSS_TARGET
```

`ALIYUN_OSS_TARGET` 应使用 `oss://bucket/path/` 形式。当前工作流不会删除 OSS 中只存在于远端的文件；如果目标目录确认由本项目独占，可再评估启用 `ossutil sync --delete`。

## 提交前检查

```bash
pnpm check
```

只有 lint 和生产构建都通过的代码才应进入 `main`。

## 本次可靠性修复的边界

- 上传完成请求支持跨秒重复提交，保留已有冲突校验。
- Just Write 未保存时，站内导航和浏览器后退统一提示；保存成功后正常返回。
- 上传连续 60 秒无进展会超时，并进入已有重试流程；用户取消不重试。
- 固定地址资源重新验证缓存，Vite 哈希资源保留长期缓存。
- AI 限额和批改任务恢复说明见 [后端配置](functions/private-auth/README.md#ai-request-limits-and-retry-behavior)。
- 本次保留现有存储协议、依赖版本和页面样式；分布式锁改造与模块拆分留待后续单独实施。

## BTCUSDT 开仓与保护单

「分析交易机会」可预览入场、止盈和止损。执行已启用且恢复任务正常时，站点所有者可以确认提交市价方案。币安确认开仓有成交后，信号函数依次提交止损和止盈，并分别展示受理状态。回踩限价和条件限价可预览。历史委托仍按分析编号查询。

私有鉴权函数设置 `BINANCE_ORDER_TICKETS_ENABLED=true` 后，POST `/api/private-auth/trading/binance/order-token` 签发只读票据和绑定草稿的提交票据。交易网关将 POST `/trade/api/signal/orders` 转发给信号函数。恢复定时触发器、执行开关与权限见 [信号函数配置说明](https://github.com/jacofun/binance-market-signal)。

## 交易日志自动扫描

站点所有者可在交易日志的「自动扫描」页查看 BTCUSDT 收盘评估和历史扫描。可以跨页勾选已有决策日志的记录，或按北京时间选择最多 7 天的区间，并复制导出的分析编号清单链接。列表与导出复用现有站点登录和币安同步短期凭证，走信号函数的 POST `/trade/api/signal/scans`。[信号函数说明](https://github.com/jacofun/binance-market-signal#btcusdt-定时-m1m2-分析)

交易日志「每日决策」读取信号函数写入的 decision 与 rebalance 对象。网站函数可以单独配置 `SIGNAL_ARCHIVE_OSS_BUCKET` 和 `SIGNAL_ARCHIVE_OSS_REGION`（可选 `SIGNAL_ARCHIVE_OSS_ENDPOINT`），指向信号函数的归档 `OSS_CONTENT_BUCKET` 与地域，不必与本站 `OSS_CONTENT_BUCKET` 相同。未配置时仍从本站私有内容 Bucket 读取。`PRIVATE_RESOURCE_ROOT` 必须与信号函数一致。变量、权限，以及把已写在旧 `OSS_BUCKET` 里的对象复制到归档桶的说明，见 [私有鉴权 README](functions/private-auth/README.md#market-signal-history)。
