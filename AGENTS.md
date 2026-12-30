# AGENTS.md

本文件面向参与本项目开发与维护的 AI Agent 及开发者，说明 `cf-email` 的架构设计、关键约定与部署流程。

## 项目简介

`cf-email` 是基于 **Cloudflare Workers + D1 + Static Assets** 构建的自定义域名收信服务（默认域名 `zhensnow.uk`，访问地址 `https://mail.zhensnow.uk`），核心能力包括：

1. **Email Routing 收信与解析**：接收 Cloudflare Email Routing 转发的邮件，通过 `postal-mime` 解析正文（HTML/纯文本）、链接、附件元数据，并自动提取验证码（OTP）。
2. **D1 持久化与定时清理**：邮件、Telegram 推送规则与系统配置存储在 D1 数据库（`cf-email-db`），通过 Cron Trigger（每小时执行一次）自动清理超过保留期（默认 7 天）的邮件。
3. **Telegram 通知与动态规则**：支持按收件人/发件人/主题/正文配置允许或静音规则，支持自定义 HTML 模板；推送消息中的验证码、收件人、发件人名称与地址均使用 `<code>` 包裹以便点击复制，并附带 Web 详情链接。
4. **极简只读 Web 邮件详情页**：无需登录认证，仅用于通过 Telegram 推送的随机 UUID 链接查看单封邮件详情。
5. **自动化 API（`/api/v1/*`）**：提供邮件查询、长轮询等信（`/api/v1/messages/wait`）、邮箱聚合、已读/删除、设置与 Telegram 规则管理接口。

## 目录结构

```text
.
├── src/
│   ├── index.ts              # Worker 入口（fetch / email / scheduled）
│   ├── types.ts              # 共享 TypeScript 类型定义（含 Env）
│   ├── routes/api.ts         # Hono API 路由（/api/health、/api/public/*、/api/v1/*）
│   ├── auth/security.ts      # 时间安全比较与 API_TOKEN 提取
│   ├── db/repository.ts      # D1 数据访问层与默认 Telegram 模板
│   ├── email/
│   │   ├── parser.ts         # postal-mime 邮件解析与链接清洗
│   │   └── otp.ts            # 验证码提取逻辑
│   └── telegram/
│       ├── rules.ts          # 推送规则匹配与优先级评估
│       └── notifier.ts       # Telegram 消息构建、HTML 转义与分段发送
├── web/                      # Vite + React 19 + Tailwind CSS v4 前端（输出到 dist/client）
│   ├── index.html            # 默认标题为中性 "404 Not Found"
│   └── src/
│       ├── App.tsx           # 解析 /#msg/<uuid> 与 /msg/<uuid>，无 ID 或 404 时显示极简 404 页面
│       ├── api.ts            # 仅调用 GET /api/public/messages/:id
│       └── components/
│           └── MessageDetail.tsx  # 纯只读详情页（HTML 沙箱/纯文本切换、OTP 复制、附件、深浅色切换）
├── migrations/
│   └── 0001_init.sql         # D1 数据库表结构（messages、tg_rules、settings）
├── test/                     # Vitest 单元测试
├── docs/API.md               # 外部 API 接入文档
└── wrangler.jsonc            # Cloudflare Workers、D1、Assets 与 Cron 配置
```

## 关键设计约束

- **Web 端无登录、纯只读**：
  - Web 端不设登录页与后台管理界面，也不提供删除/修改状态等写操作。
  - 前端同时兼容 `/#msg/<uuid>`（Telegram 默认链接格式，兼容历史通知）与 `/msg/<uuid>` 路径。
  - 直接访问根路径 `/` 或邮件 ID 不存在/已过期时，必须展示极简 `404 Not Found` 页面且不泄露系统用途。
- **后端鉴权边界**：
  - 免鉴权接口仅限 `GET /api/health` 与 `GET /api/public/messages/:id`（凭不可预测的 UUIDv4 只读访问）。
  - 所有 `/api/v1/*` 接口必须通过 `API_TOKEN` 鉴权（`Authorization: Bearer <token>` 或 `?token=`）。
- **Secrets 管理**：
  - 生产环境通过 Cloudflare Worker Secrets 配置 `API_TOKEN` 与 `TG_BOT_TOKEN`（本地开发使用 `.dev.vars`，参考 `.dev.vars.example`）。
  - 切勿将任何真实密钥提交到仓库。

## 自动部署说明

- **本项目已在 Cloudflare 配置 GitHub 仓库连接（Workers Git Integration）。**
- **向仓库推送代码（`main` 分支）会自动触发 Cloudflare 的构建与部署流程**，无需手动执行 `wrangler deploy`。
- 推送前请务必在本地完成校验，避免将无法构建或测试失败的代码推入主分支：
  ```bash
  npm test
  npm run build
  ```
- 如修改了 D1 表结构，请在 `migrations/` 目录新增递增编号的迁移 SQL 文件，并提醒或确认远程 D1 迁移是否需要同步执行（`npm run db:migrate:remote`）。

## 常用开发命令

```bash
npm install               # 安装依赖
npm test                  # 运行 Vitest 单元测试
npm run build             # 构建前端（dist/client）并执行 tsc --noEmit 类型检查
npm run dev               # 启动前端 Vite 开发服务器（代理 /api 到 127.0.0.1:8787）
npm run dev:worker        # 启动本地 Wrangler Worker 开发环境
npm run db:migrate:local  # 应用本地 D1 迁移
```
