# CF Email API 接入文档

- **Base URL**：`https://mail.zhensnow.uk`
- **数据格式**：请求与响应均为 `application/json; charset=utf-8`
- **CORS**：`/api/v1/*` 已开启全来源 CORS，支持浏览器/脚本直接调用

---

## 1. 鉴权方式

除 `/api/health` 与公开只读详情接口 `/api/public/messages/:id` 外，所有 `/api/v1/*` 接口均需鉴权。外部程序请使用配置的 **`API_TOKEN`**（推荐 Header 方式）：

1. **Bearer Header（推荐）**
   ```http
   Authorization: Bearer <YOUR_API_TOKEN>
   ```
2. **URL Query 参数（适合不方便加 Header 的场景）**
   ```text
   https://mail.zhensnow.uk/api/v1/messages?token=<YOUR_API_TOKEN>
   ```

> 鉴权失败返回 `401 Unauthorized`：`{"error": "Unauthorized"}`。

---

## 2. 接口明细

### 2.1 健康检查与公开只读详情（免鉴权）

- `GET /api/health`
- `GET /api/public/messages/:id` — 按随机 UUID 只读获取单封邮件详情（供 Telegram 跳转的 Web 详情页使用，不存在返回 `404`）

**`/api/health` 响应示例 (`200 OK`)**
```json
{
  "ok": true,
  "service": "cf-email",
  "domain": "zhensnow.uk",
  "timestamp": "2026-12-30T06:45:00.000Z"
}
```

---

### 2.2 查询邮件列表

`GET /api/v1/messages`

**Query 参数**

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `to` | string | 否 | 按完整收件邮箱精确筛选，如 `test@zhensnow.uk` |
| `from` | string | 否 | 按发件人地址模糊匹配 |
| `q` | string | 否 | 关键词搜索（匹配主题、正文、发件人、收件人、验证码） |
| `unread` | boolean | 否 | `true`/`1` 仅未读，`false`/`0` 仅已读 |
| `has_code` | boolean | 否 | `true`/`1` 仅返回识别到验证码的邮件 |
| `since` | number | 否 | 毫秒时间戳，仅返回 `receivedAt > since` 的邮件 |
| `limit` | number | 否 | 每页数量，默认 `30`，范围 `1–100` |
| `offset` | number | 否 | 分页偏移量，默认 `0` |

**响应示例 (`200 OK`)**
```json
{
  "total": 1,
  "items": [
    {
      "id": "8a1f2c3d-...",
      "recipient": "demo@zhensnow.uk",
      "sender": "no-reply@example.com",
      "senderName": "Example Auth",
      "subject": "Your verification code is 482910",
      "snippet": "Your verification code is 482910. Valid for 5 minutes.",
      "otpCode": "482910",
      "attachmentCount": 0,
      "isRead": false,
      "receivedAt": 1798612800000,
      "receivedAtIso": "2026-12-30T06:40:00.000Z"
    }
  ]
}
```

---

### 2.3 自动化长轮询等信（接码核心接口）

`GET /api/v1/messages/wait`

服务端会在单次 HTTP 请求内持续轮询 D1，一旦有符合条件的新邮件到达立即返回；若超时仍未收到，则返回 `matched: false`。

**Query 参数**

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `to` | string | 否 | 目标收件邮箱，如 `reg01@zhensnow.uk`（强烈建议指定） |
| `from` | string | 否 | 发件人模糊匹配 |
| `has_code` | boolean | 否 | `true`/`1` 仅匹配包含验证码的邮件 |
| `since` | number | 否 | 毫秒时间戳起点，默认当前时间；**建议在触发发信前记录时间戳并传入**，防止邮件在发起 wait 前已到达 |
| `timeout` | number | 否 | 最长等待秒数，默认 `20`，范围 `1–25` |

**响应示例 — 收到新邮件 (`200 OK`)**
```json
{
  "matched": true,
  "message": {
    "id": "8a1f2c3d-...",
    "messageId": "<abc@example.com>",
    "recipient": "reg01@zhensnow.uk",
    "sender": "no-reply@example.com",
    "senderName": "Example Auth",
    "subject": "您的验证码: 482910",
    "textBody": "您的验证码是 482910，5分钟内有效。",
    "htmlBody": "<p>您的验证码是 <b>482910</b>...</p>",
    "otpCode": "482910",
    "links": [
      { "href": "https://example.com/verify", "text": "立即验证" }
    ],
    "attachments": [],
    "isRead": false,
    "receivedAt": 1798612805123,
    "receivedAtIso": "2026-12-30T06:40:05.123Z"
  }
}
```

**响应示例 — 超时未收到 (`200 OK`)**
```json
{
  "matched": false,
  "message": null
}
```

---

### 2.4 获取单封邮件详情

`GET /api/v1/messages/:id`

返回完整 `MailMessage` 对象（同 `wait` 中的 `message` 字段，含 `textBody`、`htmlBody`、`otpCode`、`links`、`attachments`）。不存在返回 `404`。

---

### 2.5 标记已读 / 未读

`PATCH /api/v1/messages/:id`

**请求体**
```json
{ "isRead": true }
```

**响应 (`200 OK`)**
```json
{ "ok": true, "isRead": true }
```

---

### 2.6 删除邮件 / 清理邮箱

- **删除单封**：`DELETE /api/v1/messages/:id` → `{"ok": true}`
- **清空指定收件邮箱**：`DELETE /api/v1/messages?to=demo@zhensnow.uk`
  ```json
  { "ok": true, "mode": "recipient", "recipient": "demo@zhensnow.uk", "deleted": 12 }
  ```
- **手动触发清理过期邮件**：`DELETE /api/v1/messages?mode=expired`
  ```json
  { "ok": true, "mode": "expired", "retentionDays": 7, "deleted": 5 }
  ```

---

### 2.7 获取邮箱聚合列表

`GET /api/v1/mailboxes`

**响应示例 (`200 OK`)**
```json
{
  "domain": "zhensnow.uk",
  "mailboxes": [
    {
      "recipient": "demo@zhensnow.uk",
      "totalCount": 3,
      "unreadCount": 1,
      "latestAt": 1798612805123,
      "latestAtIso": "2026-12-30T06:40:05.123Z",
      "latestSubject": "您的验证码: 482910"
    }
  ]
}
```

---

### 2.8 全局设置与 Telegram 前缀推送规则

- **读取设置**：`GET /api/v1/settings`
- **更新设置**：`PATCH /api/v1/settings`
  ```json
  {
    "tgEnabled": true,
    "retentionDays": 7
  }
  ```

**前缀匹配与推送说明**：
- 系统始终将所有邮件推送给默认管理员（`TG_CHAT_ID`，默认 `7456905752`）。
- 若收件人邮箱 `@` 前的部分（忽略大小写）命中已启用的前缀规则，采用**最长前缀优先**原则取最精确的一条，额外再推送一份给该规则的 `chatId`（若与默认管理员相同则自动去重）。
- 每个 `prefix` 全局唯一，重复创建或修改会返回 `409 Conflict`。

- **规则列表**：`GET /api/v1/rules`
- **新增规则**：`POST /api/v1/rules`
  ```json
  {
    "prefix": "user1",
    "chatId": "123456789",
    "remark": "用户 A",
    "enabled": true
  }
  ```
  - `prefix`（必填）：收件人邮箱前缀关键字（自动转小写，不可包含 `@` 或空白字符）
  - `chatId`（必填）：目标 Telegram 用户 ID（数字字符串）
  - `remark`（可选）：备注说明
  - `enabled`（可选，默认 `true`）：是否启用
- **修改规则**：`PATCH /api/v1/rules/:id`（支持更新 `prefix`、`chatId`、`remark`、`enabled`）
- **删除规则**：`DELETE /api/v1/rules/:id`

---

### 2.9 Telegram 机器人查 ID（Webhook）

用户直接私聊机器人发送 `/start`、`/id` 或任意消息，机器人会自动回复其 Telegram `chat_id`（点击即可复制）；群聊与频道消息会被自动忽略。

- **一键注册 Webhook**：`POST /api/v1/telegram/webhook`
  - 自动调用 Telegram `setWebhook`，绑定到 `${APP_URL}/api/telegram/webhook` 并配置 `X-Telegram-Bot-Api-Secret-Token` 校验（优先使用可选环境变量 `TG_WEBHOOK_SECRET`，未配置时自动基于 `TG_BOT_TOKEN` 派生）。
  - 响应示例 (`200 OK`)：
    ```json
    {
      "ok": true,
      "webhookUrl": "https://mail.zhensnow.uk/api/telegram/webhook",
      "description": "Webhook was set"
    }
    ```
- **查看 Webhook 状态**：`GET /api/v1/telegram/webhook`
- **Webhook 回调入口**（供 Telegram 服务器调用，免 `API_TOKEN`，使用 Secret Token 校验）：`POST /api/telegram/webhook`

---

## 3. 代码接入示例

### 3.1 `curl`

```bash
# 1. 查询某邮箱最近 10 封含验证码的邮件
curl -H "Authorization: Bearer YOUR_API_TOKEN" \
  "https://mail.zhensnow.uk/api/v1/messages?to=test@zhensnow.uk&has_code=true&limit=10"

# 2. 长轮询等待新验证码（最多等 25 秒）
SINCE=$(date +%s000)
curl -H "Authorization: Bearer YOUR_API_TOKEN" \
  "https://mail.zhensnow.uk/api/v1/messages/wait?to=test@zhensnow.uk&has_code=true&since=${SINCE}&timeout=25"
```

### 3.2 Python（自动化接码完整示例）

```python
import time
import requests

BASE_URL = "https://mail.zhensnow.uk"
API_TOKEN = "YOUR_API_TOKEN"
HEADERS = {"Authorization": f"Bearer {API_TOKEN}"}

def wait_for_otp(recipient: str, max_wait_seconds: int = 60, since_ms: int | None = None) -> str | None:
    since = since_ms or int(time.time() * 1000)
    deadline = time.time() + max_wait_seconds

    while time.time() < deadline:
        timeout = min(25, max(1, int(deadline - time.time())))
        resp = requests.get(
            f"{BASE_URL}/api/v1/messages/wait",
            headers=HEADERS,
            params={
                "to": recipient,
                "has_code": "true",
                "since": since,
                "timeout": timeout,
            },
            timeout=timeout + 5,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("matched") and data.get("message"):
            return data["message"].get("otpCode")
    return None

# 使用流程：
# 1. 先记录时间戳
since_ms = int(time.time() * 1000)
# 2. 调用目标网站触发发送验证码到 reg001@zhensnow.uk
# 3. 阻塞等待验证码到达
otp = wait_for_otp("reg001@zhensnow.uk", max_wait_seconds=60, since_ms=since_ms)
print("收到验证码:", otp)
```

### 3.3 Node.js / TypeScript

```ts
const BASE_URL = "https://mail.zhensnow.uk";
const API_TOKEN = process.env.CF_EMAIL_TOKEN!;

async function waitForOtp(to: string, sinceMs = Date.now(), maxWaitSec = 60) {
  const deadline = Date.now() + maxWaitSec * 1000;

  while (Date.now() < deadline) {
    const timeout = Math.min(25, Math.max(1, Math.floor((deadline - Date.now()) / 1000)));
    const url = new URL("/api/v1/messages/wait", BASE_URL);
    url.searchParams.set("to", to);
    url.searchParams.set("has_code", "true");
    url.searchParams.set("since", String(sinceMs));
    url.searchParams.set("timeout", String(timeout));

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${API_TOKEN}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      matched: boolean;
      message: { otpCode: string | null; subject: string; textBody: string } | null;
    };
    if (data.matched && data.message) return data.message;
  }
  return null;
}
```

---

## 4. 常见状态码

| 状态码 | 含义 |
| --- | --- |
| `200` / `201` | 请求成功 |
| `400` | 请求参数缺失或格式非法（如无效 `prefix` 或 `chatId`） |
| `401` | 未提供有效 `API_TOKEN`（或 Webhook Secret Token 校验失败） |
| `404` | 邮件或规则 ID 不存在 |
| `409` | 前缀规则已存在（`prefix` 唯一冲突） |
| `502` | 调用 Telegram Bot API 失败 |
| `503` | Worker 尚未配置 `API_TOKEN` 或 `TG_BOT_TOKEN` |
