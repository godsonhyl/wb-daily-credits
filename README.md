# WorkBuddy 每日积分助手

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.txt)
[![Version](https://img.shields.io/badge/version-1.4.0-blue.svg)](SKILL.md)

自动领取 WorkBuddy「Buddy 加油站」每日积分，覆盖每日签到、派喵喵旅行与成长计划任务奖励，
并生成日报推送到常用 IM。

| 模块 | 能力 | 是否变更状态 |
| --- | --- | --- |
| 每日签到 | 自动签到并累计连签天数 | 是（幂等） |
| 派喵喵旅行 | 出发 / 到达 / 收明信片领积分 | 是（幂等） |
| 成长计划任务 | 读取任务进度，领取已完成任务的奖励 | 是（幂等） |
| 日报推送 | 生成积分日报，推送至飞书 / 企业微信 / 钉钉 / Telegram 等 | 否（只读） |

## 环境要求

| 要求 | 说明 |
| --- | --- |
| **Windows** | 已验证。macOS / Linux 仅在会话文件为明文时可用 |
| **WorkBuddy 桌面端运行中** | **硬性前提**。登录凭据仅在桌面端运行时可解密，脚本不缓存令牌 |
| **Python 3.8+** | 零第三方依赖，无需 `pip install` |
| **Node.js** | 优先使用 WorkBuddy 内置版本；缺失时可自行安装 |
| **已登录账号** | 在桌面端完成一次登录即可 |

## 安装

### 方式一：克隆仓库（推荐）

在技能目录的父目录下执行：

```cmd
git clone https://github.com/godsonhyl/wb-daily-credits.git "%USERPROFILE%\.workbuddy\skills\wb-daily-credits"
```

### 方式二：使用发布包

下载 `wb-daily-credits-v1.4.0.zip` 并解压，将其中的 `wb-daily-credits` 目录放入技能目录：

```
C:\Users\<用户名>\.workbuddy\skills\wb-daily-credits\
```

两种方式安装后的目录结构一致：`scripts\`、`references\`、`assets\` 与 `SKILL.md` 同级。

## 使用

在技能目录下打开命令行，按需执行（以下以 Windows CMD 为例，PowerShell / Git Bash 同样适用）：

```cmd
:: 1) 自检：登录态 + 4 个接口连通性
python scripts\wb_daily_credits.py doctor

:: 2) 只读巡检，查看当日可领取的积分（不变更任何状态）
python scripts\wb_daily_credits.py run --dry-run

:: 3) 执行领取
python scripts\wb_daily_credits.py run
```

在 PowerShell 或 Git Bash 中，请改用正斜杠路径（如 `python scripts/wb_daily_credits.py doctor`）。

结果直接输出到终端。附加 `--notify` 可将日报推送到飞书 / 企业微信 / 钉钉 / Telegram，
配置方式见 `references/notify.md`，配置模板见 `assets/config.example.json`。

## 自动化

脚本具备幂等性，重复运行不会重复领取，可安全用于定时任务。

**方式一：WorkBuddy 定时任务（推荐）**

在 WorkBuddy 中创建每日定时任务，prompt 填写：`运行 wb-daily-credits 技能，跑 run --notify`

**方式二：Windows 计划任务**

```cmd
schtasks /create /sc daily /st 09:00 /tn wb-daily-credits /tr "python C:\Users\<用户名>\.workbuddy\skills\wb-daily-credits\scripts\wb_daily_credits.py run --notify"
```

> 定时任务执行时桌面端需保持运行，否则会报「未找到 sidecar 控制管道」。

## 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `未找到 sidecar 控制管道` | 桌面端未运行 | 启动 WorkBuddy 桌面端 |
| `未找到本机登录会话` | 尚未登录 | 在桌面端完成一次登录 |
| `登录凭据已过期` | 令牌过期 | 在桌面端重新登录，客户端会自动回写会话文件 |
| `未找到 Node.js` | 环境缺少 node | 安装 Node，或设 `WB_DAILY_CREDITS_NODE` 指向 `~\.workbuddy\binaries\node\versions\*\node.exe` |
| 旅行状态长期为 `traveling` | 服务端分配的时长尚未到达 | 属正常状态，下次运行或使用 `run --wait` 等待到达 |
| 退出码 3 | 网络不可达 | 检查网络与代理设置 |

退出码含义：`0` 成功 / `1` 部分模块失败 / `2` 凭据缺失或过期 / `3` 网络不可达。

## 安全与合规

- 包内不含任何凭据。令牌在运行时从本机客户端解密，仅存在于内存，不落盘、不写入日志、不进入报告与推送内容。
- 脚本以只读方式访问客户端会话文件，不写入、不修改、不删除客户端任何文件。
- 仅操作使用者本人已登录账号的奖励领取，不代他人登录、不共享凭据。
- 行为类任务（「对话 1 次」「召唤专家」等）需真实使用方可达成，脚本不伪造完成状态，仅领取服务端判定已达标的奖励。
- 尊重服务端频率限制：请求间隔 ≥ 500ms，失败时指数退避。
- 推送内容仅含报告正文；webhook 仅允许 http/https。

## 接口说明

脚本直连客户端自用的未公开 HTTP 接口，并非官方开放 API，可能随版本变更或下线。
使用前请确认目标平台条款允许以自动化方式领取奖励；如不允许，可仅使用 `run --dry-run` 做只读播报。
接口契约见 `references/api.md`（返回样例均已脱敏）。

## 许可

MIT，详见 [LICENSE.txt](LICENSE.txt)。附加声明见 [NOTICE.md](NOTICE.md)。
