# Buddy 加油站 · 接口契约速查

> 全部接口均为实机联调验证（WorkBuddy Desktop 5.9.3 / 2026-11-12），非推测。
> 这些是**客户端自用的未公开接口**，可能随版本变更或下线；使用前请确认目标平台条款，
> 并仅在运行者本人已登录的账号上操作。脚本已做主备 endpoint 切换与明确报错。
> 下文所有返回样例均已脱敏：账号标识、实例 ID、昵称、连签天数、积分数值均为结构示例。

## 鉴权

**凭据来源**：本机客户端登录会话（只读）

```
Windows: %LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\workbuddy-desktop.info
```

脚本按优先级探测多个候选目录，也可用 `WB_DAILY_CREDITS_AUTH_FILE` 显式指定。
加密会话的解密助手目前**仅支持 Windows**，详见 SKILL.md「平台支持矩阵」。

**WorkBuddy 5.9+ 会话字段是 at-rest 加密的**，结构变为：

```json
{
  "account": { "uid": "<uuid>", "nickname": { "$wbEncrypted": 1, "envelope": "<base64>" } },
  "auth":    { "accessToken": { "$wbEncrypted": 1, "envelope": "<base64>" },
               "refreshToken": { "$wbEncrypted": 1, "envelope": "<base64>" },
               "expiresAt": 1796876341201, "domain": "www.workbuddy.cn" }
}
```

解密由 `scripts/wb_session_token.js` 完成（见 SKILL.md「凭据怎么来的」）。

旧版本（≤5.8）是明文：

```json
{
  "account": { "uid": "<uuid>", "nickname": "...", "enterpriseId": "" },
  "auth":    { "accessToken": "<jwt>", "refreshToken": "<jwt>",
               "expiresAt": 1795454681453, "domain": "www.codebuddy.cn" },
  "accounts": []
}
```

**请求头**：

| Header | 值 |
| --- | --- |
| `Authorization` | `Bearer {accessToken}` |
| `X-User-Id` | `{account.uid}` |
| `X-Refresh-Token` | `{refreshToken}` |
| `Content-Type` | `application/json` |
| `Accept` | `application/json` |
| `X-Enterprise-Id` / `X-Tenant-Id` | 企业账号必填（`enterpriseId` 非空时） |

**Endpoint**：

| 用途 | 地址 |
| --- | --- |
| 主 | `https://copilot.tencent.com` |
| 备 | `https://www.workbuddy.cn` |
| 备 | `https://www.codebuddy.cn` |

> ⚠️ 注意 **`/v2/plugin/...` 不是这些接口的前缀**。产品配置的 `authentication.attributes.prefixPath`
> 是 `/plugin`，但它只作用于 **auth 刷新链路**（`/v2/plugin/auth/token/refresh`）；
> 加油站业务接口仍走 `/v2/...`，加 `/plugin` 会 404。

网关是 APISIX；无 token 时返回 `401 Authorization Required`。
响应统一包裹：`{"code":0,"msg":"OK","requestId":"<uuid>","data":{...}}`，**`code != 0` 即为业务错误**。

---

## 零、令牌自续期

```
POST /v2/plugin/auth/token/refresh
headers: X-Refresh-Token: {refreshToken}
         X-Auth-Refresh-Source: plugin
         Authorization: Bearer {accessToken}   # 可选
         X-User-Id: {uid}
body: {}
```

响应 `data` 含 `accessToken`（可能也含新的 `refreshToken`）与 `expiresIn`（秒）。

> ⚠️ 这是**唯一**带 `/plugin` 前缀的接口。加油站业务接口一律 `/v2/...`。
> 与客户端 `refreshSession()` 同端点（客户端侧是 `X-Refresh-Source` 之外的
> `X-Auth-Refresh-Source: plugin`）。

## 一、每日签到

### 1.1 签到活动状态（只读）

```
POST /v2/billing/meter/checkin-activity-status
body: {}
```

实测返回 `data`：

```json
{
  "active": true,
  "today_checked_in": true,
  "streak_days": 7,
  "daily_credit": 100,
  "today_credit": 100,
  "is_streak_day": false,
  "next_streak_day": 0,
  "streak_bonus_days": 0,
  "streak_bonus_credit": 0,
  "checkin_dates": ["YYYY-MM-DD", "YYYY-MM-DD", "..."],
  "week_checkin_days": 2,
  "week_progress": [true,true,false,false,false,false,false],
  "total_credits": 700,
  "start_time": "YYYY-MM-DD 00:00:00",
  "end_time": "YYYY-MM-DD 23:59:59",
  "theme_name": "Buddy加油站",
  "season": 1,
  "activity_name": "Buddy应用",
  "claim_button_text": "立即领取",
  "action_button": { "show": true, "text": "体验Buddy应用",
                     "action": "workbuddy://home?openBuddySwitcher=true" }
}
```

### 1.2 领取每日签到

```
POST /v2/billing/meter/daily-checkin
body: {}
```

业务拒绝（已签到 / 活动结束）通过 `code` + `msg` 区分，**不抛 HTTP 异常**。
调用后建议回读 1.1 确认，避免误报。

---

## 二、派喵喵旅行

### 2.1 地点配置（只读）

```
GET /v2/activity/growth/buddy/travel/config
```

实测 4 个地点：

| id | code | name | 时长(h) | 奖励 |
| --- | --- | --- | --- | --- |
| 1 | coffee | 咖啡馆 | 1~4 | 5~10 |
| 2 | mall | 商场店铺 | 1~4 | 5~10 |
| 3 | gym | 健身房 | 1~4 | 5~10 |
| 4 | ancient_town | 古镇客栈 | 1~4 | 5~10 |

同时返回 `intro_slogans[]`、`intro_slogan_items[]`、`server_now`。

### 2.2 旅行状态（只读）

```
GET /v2/activity/growth/buddy/travel/status
```

```json
{
  "state": "arrived",              // idle | traveling | arrived
  "buddy_id": 1234567,
  "record_id": 7654321,
  "location": {"id":1,"code":"coffee","name":"咖啡馆","duration_hours":4},
  "depart_at": 1700000000,
  "arrive_at": 1700014400,
  "server_now": 1700020000,
  "letter": {"id":2,"text":"亲爱的铲屎官：...","guide_text":"..."},
  "use_deeplink": "workbuddy://discover?cardId=<cardId>",
  "daily_limit_reached": false,
  "duration_hours": 4,
  "reward_credit": 9
}
```

### 2.3 派 Buddy 出发

```
POST /v2/activity/growth/buddy/travel/depart
body: {"location_id": 1}
```

- 200 → `state:"traveling"`，服务端**随机**分配 `duration_hours`（1~4）与 `arrive_at`
- 已在旅行中 → `403 already traveling`
- **参数名必须是 `location_id`**；传 `location_code` / `id` 会 `400 invalid request`

### 2.4 收明信片领积分

```
POST /v2/activity/growth/buddy/travel/claim
body: {}
```

200 → 返回 `reward_credit`（实测 9）与 `letter` 正文，状态回到 `idle`，可立即再出发下一轮。

### 状态机

```
idle ──depart──> traveling ──(等待 arrive_at)──> arrived ──claim──> idle
                     │                                                │
                     └── 403 already traveling                        └── daily_limit_reached 则停止
```

---

## 三、成长计划

### 3.1 Buddy 信息（只读）

```
GET /v2/activity/growth/buddy/info      ← 必须 GET，POST 会 404
```

```json
{"buddy": {"instance_id":1234567,"name":"<Buddy 名称>","personality":"<性格>",
           "rarity":"SR","soul_desc":"...","appearance":{...}},
 "poll_interval_seconds": 300}
```

### 3.2 任务列表（只读）

```
GET /v2/activity/growth/tasks
```

`data.tasks[]`：

| 字段 | 说明 |
| --- | --- |
| `task_code` | 任务标识，如 `playbook_prompt` |
| `title` / `description` / `task_desc` | 文案 |
| `reward_credit` / `reward_energy` | 奖励积分 / 能量 |
| `accept_status` | `not_accepted` / `accepted` / `completed` / `claimed` |
| `progress` | `{current, target}`，未接受时为 `null` |
| `locked` | 是否锁定 |
| `jump_url` | 跳转链接（多为 `workbuddy://` 协议） |

> ⚠️ 任务达标后服务端返回 `accept_status="completed"`。领取判定：
> `claimed` → 跳过；`not_accepted` → 可接受；
> **其余一律按 `progress.current >= target` 判定可领**。

任务奖励档位：50 / 100 / 300 分。

### 3.3 批量接受任务

```
POST /v2/activity/growth/tasks/accept
body: {"task_codes": ["playbook_prompt", "chat_5"]}
```

**参数名是复数 `task_codes`（数组）**，传单数 `task_code` 会 `400 invalid request`。
返回：`{"results":[{"task_code":"playbook_prompt","status":"accepted"}]}`

### 3.4 领取单个任务奖励

```
POST /v2/activity/growth/tasks/{task_code}/claim
body: {}
```

- 200 → `{"already_claimed": true/false, "credit": N, "energy": N}`
- 未完成 → `400 task not completed`

---

## 四、其它（可选）

| 路径 | 方法 | 说明 |
| --- | --- | --- |
| `/v2/activity/workbuddy/banner` | GET | 活动横幅，当前 `code:12302 activity is offline` |
| `/v2/activity/ambassador/status` | GET | 推广大使状态 |

---

## 错误码对照

| code | 含义 | 处理 |
| --- | --- | --- |
| 0 | 成功 | — |
| 400 | 参数错误 / 任务未完成 | 检查参数名（`location_id` / `task_codes`） |
| 403（业务 code） | 已在旅行中 | 回读 status 继续 |
| 12302 | 活动已下线 | 跳过 |
| 401（HTTP） | 凭据失效 | 自动续期并重试一次；仍失败则提示重新登录 |
| 403（HTTP） | 业务状态拒绝（含已在旅行中） | 不触发令牌续期；`allow_fail` 下按业务状态返回 |

## 设计取舍

客户端的签到动作封装在 Electron 渲染进程 / 主进程内部，外部脚本无法经由公开接口调用；
本地 daemon 与 CLI 也只暴露查询接口，没有领取动作。因此本技能选择
「读取本机登录态 + 直连上述业务接口」，并用客户端同款 refresh 端点自续期。
实现细节见 `scripts/`，本文不再展开客户端内部实现与本地端口。

两点实现说明：

- 桌面端签到会额外携带设备令牌，但**不带也能成功**，故未实现。
- 只要会话字段是 at-rest 加密的，**每次冷启动都必须重新解密**；脚本刻意不缓存
  明文令牌，详见 SKILL.md「平台支持矩阵」。

> 维护提示：这些是未公开接口。客户端版本升级后，应先用 `doctor` 复核 4 个接口的
> 连通性再启用领取动作；不要依据本文档推测新端点。
