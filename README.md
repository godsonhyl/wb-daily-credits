# WorkBuddy 每日积分助手（wb-daily-credits）

同事专用说明。自动领取 WorkBuddy「Buddy 加油站」每日积分：签到、派喵喵旅行、成长计划任务奖励。

---

## 一、前置条件

| 要求 | 说明 |
| --- | --- |
| **Windows** | ✅ 已验证。macOS / Linux 仅在会话文件为明文时可用 |
| **WorkBuddy 桌面端运行中** | ⚠️ **硬前提**。凭据只在桌面端运行时才能解密，脚本不缓存令牌 |
| Python 3.8+ | 零第三方依赖，无需 pip install |
| Node.js | 优先自动用 WorkBuddy 自带版本；没有的话装一个也行 |
| 已登录账号 | 打开桌面端登录一次即可 |

## 二、安装

解压后把整个 `wb-daily-credits` 目录放到技能目录下：

```
C:\Users\<你的用户名>\.workbuddy\skills\wb-daily-credits\
```

目录结构保持原样（`scripts\`、`references\`、`assets\` 与 `SKILL.md` 同级）。

## 三、跑起来

在包目录里开命令行，依次执行：

```bash
# 1) 自检：登录态 + 4 个接口连通性
python scripts\wb_daily_credits.py doctor

# 2) 只读巡检，看看今天能领多少（不改任何状态）
python scripts\wb_daily_credits.py run --dry-run

# 3) 真正领取
python scripts\wb_daily_credits.py run
```

跑完直接看终端输出即可。想推到飞书 / 企业微信 / 钉钉 / Telegram，加 `--notify`，
配置方法见 `references/notify.md`（模板在 `assets/config.example.json`）。

## 四、每天自动跑

脚本是**幂等**的，重复运行不会重复领取，可以放心挂定时任务。

**方式一：WorkBuddy 定时任务（推荐）**
在 WorkBuddy 里新建每日定时任务，prompt 写：`运行 wb-daily-credits 技能，跑 run --notify`

**方式二：Windows 计划任务**
```cmd
schtasks /create /sc daily /st 09:00 /tn wb-daily-credits /tr "python C:\Users\<你的用户名>\.workbuddy\skills\wb-daily-credits\scripts\wb_daily_credits.py run --notify"
```

> 定时任务执行时**桌面端必须开着**，否则会报「未找到 sidecar 控制管道」。

## 五、常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `未找到 sidecar 控制管道` | 桌面端没运行 | 启动 WorkBuddy 桌面端 |
| `未找到本机登录会话` | 没登录过 | 打开桌面端登录一次 |
| `登录凭据已过期` | token 过期 | 桌面端重新登录，客户端会自动回写会话文件 |
| `未找到 Node.js` | 没有 node | 装 Node，或设 `WB_DAILY_CREDITS_NODE` 指向 `~\.workbuddy\binaries\node\versions\*\node.exe` |
| 旅行一直 `traveling` | 服务端分配的时长没到 | 正常现象，下次运行或用 `run --wait` 阻塞等到达 |
| 退出码 3 | 网络不可达 | 检查网络/代理 |

退出码含义：`0` 成功 / `1` 部分模块失败 / `2` 凭据缺失或过期 / `3` 网络不可达。

## 六、安全边界

- 包内**不含任何凭据**。令牌在运行时从你本机客户端解密，只存在于内存，不落盘、不进日志、不进报告、不进推送内容。
- 脚本**只读**客户端会话文件，不写、不改、不删客户端任何文件。
- 只操作**运行者本人已登录账号**的奖励领取，不代他人登录、不共享凭据。
- 行为类任务（「对话 1 次」「召唤专家」等）必须真实使用才能完成，脚本**不伪造完成**，只领服务端判定已达标的奖励。
- 尊重服务端频率限制，请求间隔 ≥ 500ms，失败指数退避。
- 推送内容仅含报告正文；webhook 仅允许 http/https。

## 七、接口说明

直连的是客户端自用的**未公开 HTTP 接口**，不是官方开放 API，可能随版本变更或下线。
使用前请确认目标平台条款允许以自动化方式领取奖励；如不允许，可只用 `run --dry-run` 做只读播报。
接口契约见 `references/api.md`（返回样例均已脱敏）。

## 八、许可

MIT，见 `LICENSE.txt`。作者署名保留原作者。额外声明见 `NOTICE.md`（本技能直连客户端未公开接口，非官方开放 API）。
