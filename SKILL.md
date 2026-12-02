---
name: wb-daily-credits
display_name: WorkBuddy 每日积分
display_name_en: WorkBuddy Daily Credits
description: |
  WorkBuddy 每日积分 —— 自动领取 WorkBuddy「Buddy 加油站」积分。读取本机登录态，直查加油站接口，
  完成每日签到、派喵喵旅行（出发/到达/收明信片领积分）、成长计划任务领奖，生成每日积分播报并推送到
  飞书/企业微信/钉钉/Telegram/Server酱等 IM 终端。支持幂等重复运行、试运行巡检与定时任务
  （Windows 已验证；加密会话每次启动需 WorkBuddy 桌面端在线）。
  当用户提到「领积分」「签到」「加油站」「派喵喵旅行」「Buddy 旅行」「成长计划」「积分播报」
  「每日积分」「自动签到」时使用本技能。
description_zh: >
  自动领取 WorkBuddy「Buddy 加油站」积分：每日签到、派喵喵旅行（出发/收明信片/领积分）、
  成长计划任务领奖，生成每日积分播报并推送到飞书、企业微信、钉钉、Telegram 等 IM。
  幂等可重复运行，支持试运行巡检与定时任务；Windows 已验证，每次启动需 WorkBuddy 桌面端在线以解密本机登录态。
description_en: >
  Automatically claim WorkBuddy "Buddy Fuel Station" credits: daily check-in, Buddy cat travel
  (depart / collect postcard / claim), and growth-plan task rewards. Generates a daily credit
  digest and pushes it to Feishu, WeCom, DingTalk, Telegram, ServerChan or any custom webhook.
  Idempotent, dry-run capable, and suitable for scheduled runs. Windows-only for encrypted sessions;
  the WorkBuddy desktop app must be running on each start to decrypt the local session.
category: productivity
tags: [productivity, automation, checkin, notification, scheduler]
origin: custom
version: 1.4.0
license: MIT
author: huyl
---

# WorkBuddy 每日积分（wb-daily-credits）

把 WorkBuddy「Buddy 加油站」每天能领的积分一次性拿满，并把日报推到你的 IM。

## 它能做什么

| 模块 | 能力 | 是否改状态 |
| --- | --- | --- |
| 每日签到 | 读取签到状态 → 未签则领取，记录连签天数 | 是（幂等） |
| 派喵喵旅行 | 状态机驱动：idle→出发，arrived→收明信片领积分，traveling→等待 | 是（幂等） |
| 成长计划任务 | 只读任务进度 + 领取**已完成**任务的奖励 | 是（幂等） |
| Buddy 信息 | 只读成长计划里的 Buddy（名字/稀有度/性格） | 否 |
| 积分播报 | 生成文本 / Markdown / JSON 日报 | 否 |
| IM 推送 | 飞书、企业微信、钉钉、Telegram、Server酱、自定义 webhook | 否 |

**边界（重要）**：任务本身（「对话 1 次」「召唤 5 次专家」等）需要真实使用才能完成。
本技能**不伪造完成**，只负责把已完成的奖励领掉、并把剩余任务列进待办提醒。

## 快速开始

```bash
# 0) 先自检本机登录态与接口连通性
python scripts/wb_daily_credits.py doctor

# 1) 只读巡检，查看当日可领取的积分（不变更任何状态）
python scripts/wb_daily_credits.py run --dry-run

# 2) 真正跑闭环
python scripts/wb_daily_credits.py run

# 3) 跑完推送到 IM
python scripts/wb_daily_credits.py run --notify
```

## 命令参考

```
doctor                          本机登录态 + 4 个接口连通性自检
  --refresh                     先用 refresh token 自续期再自检
run                             跑完整闭环（签到 + 旅行 + 任务）
  --dry-run                     只读，不做任何领取
  --notify                      推送日报到 IM
  --channel feishu wecom       只推送指定通道
  --wait                        阻塞等待旅行到达，拿满当天旅行次数
  --only checkin|travel|tasks|buddy
                                只跑指定模块
  --accept-tasks                自动接受未接受的任务（默认开启，接受后才开始算进度）
  --no-accept-tasks             不自动接受新任务
  --location max_reward|random|fixed:1
                                旅行地点策略，默认挑奖励上限最高的
  --json / --markdown           机器可读输出
  -v, --verbose                 打印每个请求的状态码与 requestId
notify                          只推送最近一次报告
```

退出码：`0` 成功 / `1` 部分模块失败 / `2` 凭据缺失或过期 / `3` 网络不可达。

## 凭据怎么来的

脚本**只读**本机 WorkBuddy 客户端的登录会话文件：

```
Windows: %LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\workbuddy-desktop.info
```

**WorkBuddy 5.9+ 的会话字段是 at-rest 加密的**（`{$wbEncrypted, envelope}`，AES-256-GCM）。
密钥不在磁盘上，而是由 `sidecar` 进程持有，仅在创建 CLI 会话时通过**本地命名管道**明文下发。

因此脚本带一个 Node 助手 `scripts/wb_session_token.js`：

1. 父进程创建一条专用本地管道（relay）并监听
2. 枚举 `\\.\pipe\` 找到 `sidecar-control`，用 JSON-RPC `session.create`
   让 sidecar 以助手脚本的 `--receiver` 模式拉起子进程
3. sidecar 把 bootstrap（含 32 字节对称密钥）推到子进程管道；
   子进程**经 relay 管道原样转发给父进程**，全程纯内存
4. 父进程用该密钥解密会话文件，明文令牌仅经 stdout 交给 Python 脚本

bootstrap、对称密钥、明文令牌**全程只在内存与本地 IPC 中**，
不落盘、不进日志、不进报告、不进推送内容。助手不写任何临时文件，
也没有「输出文件」参数；调用方必须直接捕获 stdout，不要回显。

- 需要 Node.js：优先用 WorkBuddy 自带的（`~/.workbuddy/binaries/node/versions/*/node.exe`），
  也可用 `WB_DAILY_CREDITS_NODE` 或 `CODEBUDDY_NODE_BIN` 指定
- 需要 WorkBuddy 桌面端**正在运行**（sidecar 进程存在才会下发密钥）
- 旧版本（≤5.8）会话文件是明文 JSON，脚本直接可读，无需 Node

### 平台支持矩阵

| 场景 | Windows | macOS / Linux |
| --- | --- | --- |
| 明文会话（≤5.8 或 `WB_DAILY_CREDITS_AUTH_FILE` 指向明文文件） | 已验证 | 代码路径可用，未实机验证 |
| at-rest 加密会话（5.9+） | 已验证（sidecar 命名管道） | **不支持**，助手会明确报错退出 |

加密会话的解密通道依赖 Windows 命名管道，macOS / Linux 上 sidecar 的等价 IPC
尚未适配。在这两个平台上请勿依赖定时任务自动领取，或自行提供可解析的明文会话文件。

### 令牌自续期

解密拿到的不只是 access token，还有 **refresh token**。脚本用客户端同款端点
`POST /v2/plugin/auth/token/refresh`（带 `X-Refresh-Token` + `X-Auth-Refresh-Source: plugin`）
在**单次运行内**自行续期：

- access token 过期 → `run` 会先自动续期再继续；续期失败才提示重新登录
- 接口返回 HTTP 401 → 自动续期并重试该请求
- HTTP 403 按业务状态处理（例如「已在旅行中」），不再误判为令牌过期
- `doctor --refresh` 可手动触发一次续期

**续期动作本身不需要桌面端在线，但它解决不了冷启动问题**：脚本不会把明文令牌
缓存到磁盘（这是刻意的安全取舍），所以**每次进程启动都要重新解密会话文件**，
也就是每次都需要桌面端 sidecar 在线。定时任务要能稳定跑，前提是那个时间点
WorkBuddy 桌面端处于运行状态；否则会如实报「未找到 sidecar 控制管道」并退出。

无人值守的失败条件因此有三个：桌面端未运行、refresh token 已失效、网络不可达。
脚本对三者都不会伪造成功结果。

- 脚本会按序探测多个候选路径；也可设 `WB_DAILY_CREDITS_AUTH_FILE` 强制指定
- **token 只在内存中，不落配置、不进日志、不进推送内容**，任何输出均为掩码

如果 `doctor` 报「未找到会话」：打开 WorkBuddy 桌面端登录一次即可。
如果 `doctor` 报「未找到 sidecar 控制管道」：WorkBuddy 桌面端未运行，先启动它。

## 配置 IM 推送

配置文件位置：`%APPDATA%\wb-daily-credits\config.json`（Windows）
macOS：`~/Library/Application Support/wb-daily-credits/config.json`
Linux：`~/.local/share/wb-daily-credits/config.json`

也可以设 `WB_DAILY_CREDITS_CONFIG` 指向自定义路径。

最小示例（同时推飞书 + 企业微信）：

```json
{
  "notify": {
    "feishu": {
      "enabled": true,
      "webhook_url": "https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxx",
      "secret": ""
    },
    "wecom": {
      "enabled": true,
      "webhook_url": "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxx"
    }
  }
}
```

完整字段与多通道配置见 `references/notify.md`。
密钥建议用 `${ENV_VAR}` 占位，避免明文入库。

## 无人值守

脚本是幂等的，重复运行不会重复领取。配一个定时任务即可让它每天自动跑：

- **WorkBuddy 定时任务**：用 `automation_update` 建一个每日任务，prompt 写「运行 wb-daily-credits 技能，跑 run --notify」
- **Windows 计划任务**：`schtasks /create /sc daily /st 09:00 /tn wb-daily-credits /tr "python <skill目录>\scripts\wb_daily_credits.py run --notify"`
- **cron**：`0 9 * * * python3 <skill目录>/scripts/wb_daily_credits.py run --notify`

想一次拿满当天旅行次数，用 `run --wait --notify`（会阻塞到 Buddy 回来）。

> ⚠️ **无人值守的硬前提**：脚本不缓存明文令牌，**每次启动都要重新解密会话文件**，
> 因此定时任务执行时 WorkBuddy 桌面端必须处于运行状态（sidecar 在线）。
> 若报「未找到 sidecar 控制管道」，说明桌面端没开，脚本会如实失败退出，不会重试或伪造结果。
> cron 那一行仅在会话文件为明文时可用，见上方「平台支持矩阵」。

## 适用范围与合规

发布到公开仓库前请先确认目标仓库与平台的条款，本技能有明确的适用边界：

- 它直连的是**客户端自用的未公开 HTTP 接口**，不是官方开放 API；接口可能随版本变更或下线。
  发布方与使用者需自行承担接口变更带来的失效风险，本技能不承诺长期可用。
- 它只操作**运行者本人已登录账号**的奖励领取，不代他人登录、不批量注册、不共享凭据。
- **不伪造任务完成**：行为类任务（对话、召唤专家等）必须真实使用才能达标，
  脚本只领取服务端判定为已达标的奖励，并遵守 `daily_limit_reached` 与请求间隔。
- 若平台条款禁止以自动化方式领取积分/奖励，请勿在对应环境启用 `--notify` 以外的领取动作，
  可只用 `run --dry-run` 做只读播报。

## 幂等保证

- 签到：先读 `today_checked_in`，已签直接跳过；领取失败会回读状态确认，不会误报
- 旅行：严格按服务端 `state` 状态机推进；`403 already traveling` 会回读状态继续
- 任务：对**所有非 claimed 状态**的任务按「是否达标」判定后调 claim。
  服务端已完成任务返回 `accept_status="completed"`；判定规则为
  `claimed` 跳过 / `not_accepted` 可接受 / 其余一律按 `progress.current >= target` 判定可领。
  已领返回 `already_claimed`。
- 尊重服务端 `daily_limit_reached`，到顶即停，不硬刷

## 安全约定

1. bootstrap、对称密钥、token 全程只在内存与本地 IPC；日志/报告/推送中一律掩码，
   `doctor` 打印的 uid 也做掩码
2. 只读客户端会话文件，不写、不改、不删客户端任何文件；凭据助手不产生临时文件
3. 不伪造任务完成、不绕过频率限制；请求间隔 ≥ 500ms，失败指数退避
4. 推送内容仅含报告正文，不含任何凭据；webhook 仅允许 http/https
5. 配置文件支持 `${ENV_VAR}` 占位；状态文件与日志按 0600 best-effort 收紧，
   日志保留最近 30 天
6. 只在运行者本人的已登录账号上操作，不代他人登录、不共享凭据

## 排障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `未找到本机登录会话` | 会话文件不存在 | 打开 WorkBuddy 桌面端登录一次；或设 `WB_DAILY_CREDITS_AUTH_FILE` |
| `登录凭据已过期` | token 过期 | 打开桌面端重新登录，客户端会自动回写会话文件 |
| `未找到 sidecar 控制管道` | 桌面端未运行 | 启动 WorkBuddy 桌面端（sidecar 进程持有 at-rest 密钥） |
| `未找到 Node.js` | 无 node 可执行 | 装 Node，或设 `WB_DAILY_CREDITS_NODE` 指向 `~/.workbuddy/binaries/node/versions/*/node.exe` |
| `at-rest 解密助手目前仅支持 Windows` | macOS / Linux 上的加密会话 | 该平台尚未适配 sidecar IPC；改用可解析的明文会话文件 |
| `退出码 3` | 网络不可达 | 检查网络/代理；脚本会自动在主备 endpoint 间切换 |
| 旅行一直 traveling | 服务端分配的时长未到 | 用 `--wait` 阻塞等待，或下次运行再领 |
| 推送没收到 | 配置未生效 | 检查 `config.json` 路径；`doctor` 会打印已配置的通道 |

## 文件

```
scripts/wb_daily_credits.py     主程序（零第三方依赖，Python 3.8+）
scripts/wb_session_token.js  凭据助手：接收 sidecar bootstrap 并解密 at-rest 会话
references/api.md            接口契约速查（返回样例已脱敏）
references/notify.md         IM 推送配置指南
assets/config.example.json   配置模板
LICENSE.txt                  MIT 许可证
```

接口全表见 `references/api.md`，返回样例均为脱敏占位值。
