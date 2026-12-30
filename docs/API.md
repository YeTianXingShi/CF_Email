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

### 2.8 全局设置与 Telegram 推送规则

- **读取设置**：`GET /api/v1/settings`
- **更新设置**：`PATCH /api/v1/settings`
  ```json
  {
    "tgEnabled": true,
    "tgDefaultAction": "allow",
    "retentionDays": 7
  }
  ```
- **规则列表**：`GET /api/v1/rules`
- **新增规则**：`POST /api/v1/rules`
  ```json
  {
    "name": "静音广告发件人",
    "action": "mute",
    "matchField": "sender",
    "matchType": "contains",
    "pattern": "newsletter@",
    "priority": 10,
    "enabled": true
  }
  ```
  - `action`：`allow` | `mute`
  - `matchField`：`recipient` | `sender` | `subject` | `body` | `any`
  - `matchType`：`exact` | `contains` | `suffix` | `regex`
- **修改规则**：`PATCH /api/v1/rules/:id`
- **删除规则**：`DELETE /api/v1/rules/:id`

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
| `400` | 请求参数缺失或格式非法（如无效正则表达式） |
| `401` | 未提供有效 `API_TOKEN` |
| `404` | 邮件或规则 ID 不存在 |
| `503` | Worker 尚未配置 `API_TOKEN` |
