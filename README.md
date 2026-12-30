# CF Email (`cf-email`)

Cloudflare Workers 邮件接收、D1 持久化存储、验证码自动提取、动态 Telegram 规则推送与响应式 Web 邮箱系统。

## 功能特性

- **标准 MIME 解析**：基于 `postal-mime`，支持 UTF-8 / GBK / 嵌套 multipart、安全链接提取、附件元数据记录（不占 R2）。
- **验证码自动提取**：识别中英文常见 4–8 位验证码，Web 端一键复制，Telegram 通知顶部 `<code>` 高亮展示。
- **D1 持久化与自动清理**：邮件、邮箱汇总、系统设置、Telegram 规则全部存入 D1（`cf-email-db`）；Cron Trigger 每小时自动清理超过保留期（默认 7 天，可调）的邮件。
- **动态 Telegram 推送规则**：支持全局开关、默认策略（黑名单/白名单模式）、按收件人/发件人/主题/正文（精确/包含/后缀/正则）设置静音或允许，并支持自定义 HTML 模板。
- **安全隔离鉴权**：
  - Web 端使用 `ADMIN_PASSWORD` 登录，签发 `HttpOnly + Secure + SameSite=Lax` HMAC-SHA256 会话 Cookie。
  - API 端使用独立 `API_TOKEN`（`Authorization: Bearer <token>` 或 `?token=`）。
- **自动化等信 API**：支持 `GET /api/v1/messages/wait?to=...&since=...&timeout=25` 长轮询等待新邮件/验证码。
- **响应式 Web 邮箱**：暗黑/浅色主题切换、移动端适配、一键生成随机 `@zhensnow.uk` 地址、安全沙箱 HTML 预览、手动清理与按邮箱清空。

## Secrets 配置

部署后需在 Cloudflare Dashboard（或通过 Wrangler）为 Worker `cf-email` 设置以下 Secret：

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put API_TOKEN
npx wrangler secret put TG_BOT_TOKEN
```

## API 速查

完整参数说明、响应示例以及 `curl` / Python / Node.js 自动化接码示例请见：[docs/API.md](./docs/API.md)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/messages` | 查询邮件列表，支持 `to`, `from`, `q`, `unread`, `has_code`, `since`, `limit`, `offset` |
| `GET` | `/api/v1/messages/wait` | 长轮询等信，支持 `to`, `from`, `has_code`, `since`, `timeout`（1–25s） |
| `GET` | `/api/v1/messages/:id` | 获取单封邮件详情（含验证码、HTML/纯文本、附件元数据） |
| `PATCH` | `/api/v1/messages/:id` | 标记已读/未读：`{"isRead": true}` |
| `DELETE` | `/api/v1/messages/:id` | 删除单封邮件 |
| `DELETE` | `/api/v1/messages?mode=expired` | 手动清理过期邮件 |
| `DELETE` | `/api/v1/messages?to=<email>` | 清空指定收件人邮箱 |
| `GET` | `/api/v1/mailboxes` | 按收件人聚合邮箱列表 |
| `GET/PATCH` | `/api/v1/settings` | 读取/更新全局设置（TG 开关、默认策略、模板、保留天数） |
| `GET/POST/PATCH/DELETE` | `/api/v1/rules` | Telegram 推送规则 CRUD |

## 本地开发与部署

```bash
npm install
npm test
npm run build
npm run deploy
```
