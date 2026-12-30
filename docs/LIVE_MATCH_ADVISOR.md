# 实时对局局面决策（Live Match Advisor）客户端接入文档

- **目标版本**：`feat/live-match-advisor`（Phase 2 首个桌面端接入）
- **后端接口**：`POST https://data.dtodo.cn/api/v1/{locale}/advise`（由 `ARAMGG_DATA_API_ORIGIN` 配置）
- **适用范围**：`aramgg_client` Electron 主进程、Preload 桥接与 Vue 渲染层

---

## 1. 功能定位与安全 / 隐私边界

本功能用于在海克斯大乱斗（ARAM Mayhem）局内，结合**实时敌我 10 人阵容、双方已购装备、当前金币、对局阶段、当局已选与候选海克斯**，向 `data.dtodo.cn` 请求确定性局面评分，并在客户端展示：

1. 敌我阵容威胁画像（物理/法术伤害占比、高回复/多前排/强护盾/强控/爆发/消耗威胁标签、己方短板）；
2. 当前候选海克斯（3 选 1 / 4 选 1）的局势加权综合排序、分项打分、三组合命中胜率与后期避坑提醒；
3. 针对本局敌方阵容与当前流派的下一件核心/对策装备推荐、金币不足时的过渡小件提示（如 800 金死刑宣告 / 湮灭宝珠 / 棘刺背心）及鞋子替换建议。

### 必须遵守的安全与合规红线

- **严禁内置任何 API Key**：开源仓库与安装包绝不包含任何硬编码或默认 `hx_live_*` Key；必须由用户在「ARAMGG 助手」主窗口自行填入个人 Key。
- **主进程加密隔离存储**：API Key 由主进程通过 Electron `safeStorage` 加密后存入 `app-paths.ts` 管理的配置目录，**不加入 `RENDERER_STORE_KEYS` 白名单**；渲染进程永远只能读取脱敏后的 `maskedKey`（如 `hx_live_****1234`），且日志严禁打印明文 Key。
- **严禁上传个人身份标识**：发送到 `/api/v1/{locale}/advise` 的 JSON 仅包含匿名数字 ID（英雄 ID、装备 ID、海克斯 ID）与金币/游戏时间/人头差，**绝不包含** `PUUID`、`Riot ID`、召唤师名称或对局 `gameId`。
- **本机自动读取和线上分析**。开局、阵亡、复活、候选或已选变化时自动更新快照。保存个人 Key 后，阵亡、出现一轮候选或新选中命运之武器时自动分析。阵亡与选卡同时发生时合并请求，每次成功消耗 3 点。
- **严格校验目标域名**：仅允许向显式配置的 `ARAMGG_DATA_API_ORIGIN`（默认 `https://data.dtodo.cn`，开发可指向本地 `http://127.0.0.1:*`）发送携带 `Authorization` 头的请求，禁止随意跟随外部重定向。

---

## 2. 总体架构与模块划分

```text
[Riot LiveClient 2999]   [Tencent Log / OCR]   [LCU 只读状态]
          │                      │                    │
          └──────────────┬───────┴────────────────────┘
                         ▼
   src/main/services/live-advisor/live-snapshot.ts  (脱敏快照采集)
                         │
                         ▼
   src/main/services/live-advisor/session.ts        (局势触发与赛后复盘)
   src/main/services/live-advisor/advisor-client.ts ──► POST /api/v1/{locale}/advise
   src/main/services/live-advisor/api-key-store.ts      (safeStorage 加密读取 Key)
                         │
                         ▼
   src/main/services/live-advisor/ipc-handlers.ts   (trustedIpcMain 鉴权)
                         │
                         ▼
   src/preload/preload.ts ──► src/renderer/native/electron-api.ts
                         │
          ┌──────────────┴──────────────────┐
          ▼                                 ▼
 LiveAdvisorConfig.vue             LiveAdvisorPanel.vue
 (主窗口 Key 配置 & 连通测试)      (英雄详情窗「实时决策」Tab)
```

### 新增文件清单

| 层级 | 文件路径 | 职责 |
| --- | --- | --- |
| 共享类型 | `src/shared/live-advisor-types.ts` | Key 状态、脱敏对局快照、请求/响应体与额度头类型定义 |
| IPC 契约 | `src/shared/ipc-contract.ts` | 配置、快照、会话、复盘和分析的类型化方法及事件 |
| 主进程服务 | `src/main/services/live-advisor/api-key-store.ts` | API Key 格式校验、`safeStorage` 加密存取与脱敏输出 |
| 主进程服务 | `src/main/services/live-advisor/live-snapshot.ts` | 解析 LiveClient `allgamedata` + 实时海克斯状态为匿名请求体 |
| 主进程服务 | `src/main/services/live-advisor/advisor-client.ts` | 调用 `POST /api/v1/{locale}/advise`、解析额度头与错误归一化 |
| 主进程服务 | `src/main/services/live-advisor/diagnostics.ts` | 脱敏日志摘要工具（完整匿名入参、快照诊断与分析结果结构化摘要） |
| 主进程服务 | `src/main/services/live-advisor/service.ts` | 编排采集、缓存最近结果、离线示例快照连通测试与全链路 `INFO` 日志 |
| 主进程会话 | `src/main/services/live-advisor/session.ts` | 自动快照与线上分析去重，在本机生成最近一局复盘 |
| 主进程 IPC | `src/main/services/live-advisor/ipc-handlers.ts` | 通过 `trustedIpcMain` 注册分析相关 IPC 通道 |
| 渲染层配置 | `src/renderer/components/LiveAdvisorConfig.vue` | 主窗口个人 API Key 配置、打开控制台领 Key、一键连通测试 |
| 渲染层局内 | `src/renderer/components/LiveAdvisorPanel.vue` + `live-advisor/LiveAdvisorResult.vue` | 英雄详情窗「实时决策」Tab 面板（窄侧边栏保持原 2 Tab） |
| 渲染层赛后 | `src/renderer/components/LiveAdvisorRecap.vue` | 主窗口「最近一局复盘」 |
| 渲染层多语言 | `src/renderer/i18n/live-advisor.ts` | `zh-CN`、`en-US`、`zh-TW`、`ko-KR` 四语词条 |
| 单元测试 | `tests/unit/live-advisor.test.ts` + `live-advisor-diagnostics.test.ts` | Key 存储、脱敏快照提取、未识别英雄诊断、日志脱敏与 HTTP 契约单测 |

---

## 3. 实时对局数据采集规则

### 3.1 本地 Live Client Data（`127.0.0.1:2999/liveclientdata/allgamedata`）

主进程复用 `lcuService.getLiveClientAllGameData()` 读取本地实时数据，按以下规则提取并立即丢弃全部玩家名称：

1. **定位当前玩家**：优先用 `activePlayer.riotId` / `riotIdGameName` / `summonerName` 在 `allPlayers[]` 中精确匹配己方条目；仅用于区分阵营与提取当前英雄/装备，不向下游保留任何玩家名。
2. **英雄名 → 英雄 ID**：通过当前语言 `loadChampionRoster()` 构建映射表，优先解析 `rawChampionName`（如 `game_character_displayname_Ezreal` → `ezreal`）匹配 `alias`，其次匹配本地化 `name` / `title` / `nameEN` / `nameCN`。
3. **阵容与装备提取**：
   - `myChampion`：当前玩家英雄 ID；
   - `allyChampions`：同队其余玩家英雄 ID（最多 4 名）；
   - `enemyChampions`：对立阵营玩家英雄 ID（最多 5 名）；
   - `myItems`：当前玩家 `items[].itemID` 去重后的正整数数组（最多 12 件）；
   - `enemyKeyItems`：敌方所有玩家 `items[].itemID` 去重并过滤饰品/魄罗佳肴（`3340`, `3363`, `3364`, `2052`）后的数组（最多 30 件）；
   - `gold`：`Math.floor(activePlayer.currentGold)`；
   - `gameState`：`gameTimeSeconds = Math.floor(gameData.gameTime)`，`killsDiff = 己方总击杀 - 敌方总击杀`。

### 3.2 当局海克斯状态（`myAugments` & `candidateAugments`）

- **`candidateAugments`**：从 `autoScreenshotService.getLiveAdvisorAugmentState()` 获取当前检测到的三选一 / 四选一候选海克斯 ID（兼容国服腾讯日志源与全服 PaddleOCR）。
- 候选出现时先在实时决策面板显示本英雄的本地胜率。线上排序仅在返回结果与当前候选仍一致时展示。
- **`myAugments`** 汇总本人本局已选海克斯 ID，去重后最多 5 个。保留国服腾讯日志确认的选择。所有区服都兼容 `/liveclientdata/allgamedata` 的可选字段 `activePlayer.myAugments`，仅接受 ID 数组。这个字段是兼容性假设，目前没有海外服原始录制证明 Riot 会返回它。
- **选中命运之武器**。本人已选列表新增 `3081` 后，等候选面板清空再额外请求一次出装建议（`mode=items`）。空列表、仅为候选、首次加载时已持有、重连恢复、同局重复识别均不补发。只要分析成功且有出装建议，快捷面板和完整面板就标注「选中命运之武器」。游戏在前台并允许弹窗时，自动浮窗显示 8 秒。

第五个已选海克斯的实战记录、后端改动点和验收用例见[实时决策支持第五个已选海克斯](./LIVE_MATCH_ADVISOR_FIFTH_AUGMENT.md)。

对局结束后，主窗口「最近一局复盘」显示赛果和关键决策。每条成功建议记录当时的局内时间、金币、击杀差、推荐及理由。可观测到实际海克斯选择时，会与建议一同显示。客户端本地保留最近一局和最多 12 条成功建议，卡片内可删除该局复盘。

### 3.3 离线 / 非对局降级策略

- **选人阶段（`ChampSelect`）**：`2999` 端口尚未开启，快照回退为 `source: 'champ-select'`（带当前选中英雄 ID），界面清晰提示“进入对局后即可自动读取双方 10 人阵容与实时装备”。
- **主窗口连通测试 / 离线体验**：支持传入 `useSampleMatch: true` 及 4 组经典预设敌方阵容 `samplePreset`（`high-heal` 多回血 / `heavy-ap-cc` 4AP 强控 / `heavy-shield` 多护盾 / `heavy-frontline` 多前排），不依赖打开英雄联盟客户端即可在「实时决策」Tab 切换不同对手类型实测线上接口与 UI 展示。
- **一键复制脱敏诊断摘要**：面板顶部提供「复制诊断」按钮，直接复制最近一次快照与返回/错误的脱敏 JSON（不含明文 Key、召唤师名或 PUUID），无需手动翻找日志文件。

---

## 4. 后端接口契约与错误码处理

### 4.1 语言映射

| 客户端语言 (`SupportedDataLocale`) | API 路径 `{locale}` |
| --- | --- |
| `zh-CN` | `zh-CN` |
| `zh-TW` | `zh-TW` |
| `en-US` | `en` |

### 4.2 响应头额度字段

| 响应头 | 含义 |
| --- | --- |
| `x-credits-cost` | 本次消耗 credits（成功为 `2`，失败退款为 `0`） |
| `x-credits-used-today` | 当日已用 credits |
| `x-credits-daily` | 当日总额度（Free `200` / Community `500`） |
| `x-credits-remaining` | 当日剩余额度 |
| `x-credits-bonus-remaining` | 永久额度包剩余 credits |
| `x-advisor-tier` | `personal_limited`（个人双窗 `6/min + 20/10min`）或 `paid_unlocked` |
| `x-advisor-remaining-1m` / `x-advisor-remaining-10m` | 个人档 1 分钟 / 10 分钟窗口剩余次数 |

### 4.3 常见状态码与客户端提示

| HTTP 状态 / `error` | 客户端归一化 `errorCode` | UI 处理建议 |
| --- | --- | --- |
| 未配置 Key | `missing_api_key` | 引导前往主窗口配置个人 Key 或打开 `developer.html` |
| `401 invalid_api_key` | `invalid_api_key` | 提示 Key 无效或已重置，引导重新粘贴 |
| `429 quota_exceeded` | `quota_exceeded` | 展示当日/永久余额已耗尽及开发者后台入口 |
| `429`（冷却/限流） | `rate_limited` | 读取 `Retry-After` 展示精确等待秒数 |
| `503 advisor_rate_limit_unavailable` | `advisor_rate_limit_unavailable` | 共享限流服务不可用，服务端在预留额度前拒绝。仍有效的自动触发按 `Retry-After` 补试一次 |
| 其他 `503` | `service_unavailable` | 提示分析服务暂时不可用 |
| 网络错误 | `network_error` | 提示检查网络或代理设置 |
| 客户端等待超时 | `request_timeout` | 提示稍后重试，默认等待完整响应最多 45 秒 |

打包客户端可使用系统网络设置。需要为分析请求单独指定开发代理时，在本地开发配置里设置 `ARAMGG_LIVE_ADVISOR_PROXY_URL`（HTTP 或 HTTPS 代理）。排查时用响应日志中的 `transport` 确认实际路径。

如果持续出现 `503 advisor_rate_limit_unavailable`，在后端核对 EdgeOne 到内部计数代理的请求日志，以及该代理是否能使用生产环境中的 `MCP_RATE_LIMIT_URL` 和 `MCP_RATE_LIMIT_SECRET` 调用支持 `/advisor/reserve` 的计数 Worker。个人档达到频率上限时返回 `429`。

---

## 5. 本地验证与开发测试

```bash
# 运行实时决策模块单元测试
npx vitest run live-advisor

# 全量校验（提交前必跑）
npm run test:unit
npm run lint
npm run type-check
npm run build
```

实机联调步骤：
1. 启动 `npm run dev`，在主窗口「实时对局决策」卡片填入你在 `https://data.dtodo.cn/developer.html` 获取的 `hx_live_*` 个人 Key 并点击保存。
2. 点击「测试连接」确认接口返回 `200`、延迟与剩余额度。
3. 进入一局海克斯大乱斗。开局后保存的 Key 会同步到已打开的「实时决策」面板。检查阵亡、复活和候选变化能否刷新快照。若选中命运之武器，核对已选列表新增 3081 后是否只多出一次出装分析，且推荐标题带有选中标记。主窗口的连接测试和面板的手动分析仍可用。
4. 从主窗口打开「局内速查」。同一个透明浮窗显示实时决策与常规出装，正文点击穿透。长按标题栏可拖动，松手保存位置。点击标题栏关闭按钮可立即收起，浮窗默认约 8 秒关闭。macOS 也可按住 Tab 打开，松手关闭。
5. 离线调试时，进入「主页 → 开发者工具 → 窗口预览」。点击「测试局内速查」查看浮窗和示例实时建议，或点击「测试赛后复盘」查看展开的决策示例。两个预览均无需对局或 API Key，示例复盘不会写入最近一局。

---

## 6. 实机排查与调试日志速查

全部关键步骤默认以 `INFO` / `WARN` 级别落盘到客户端日志目录的 `app-YYYY-MM-DD.log`（无需额外调低 `LOG_LEVEL`），搜索 `[live-advisor]` 即可串联整次对局分析链路：

| 日志关键字 | 排查内容 |
| --- | --- |
| `[live-advisor] key status checked` / `personal API key updated` / `rejected` | Key 是否生效、加密模式（`safeStorage` / 回退）、掩码后四位、目标 `apiOrigin` 及格式拒绝原因（不记录明文 Key） |
| `[live-advisor] session selected augments updated` / `cleared` | 本局已选海克斯的增量追加与离开 `InProgress` 时的自动清空 |
| `[live-advisor] collect snapshot start` | 当前语言、本地英雄表加载数量、LCU 监控阶段、当前已捕获的 `myAugments` 与 `candidateAugments` |
| `[live-advisor] live-client snapshot collected` / `unavailable` / `probe threw error` | `127.0.0.1:2999` 探测耗时、命中玩家方式（`identity` / `fallback-champion` / `none`）、阵营、游戏模式与未映射英雄 `unresolvedRawChampions` |
| `[live-advisor] analyze request start` | 实际请求 URL 与完整匿名 JSON 入参（双方英雄 ID、双方装备 ID、已选与候选海克斯 ID、金币与人头差） |
| `[live-advisor] analyze succeeded` / `analyze failed` | 客户端端到端耗时、服务端耗时、`dataVersion`/`publicPatch`、敌方威胁画像、候选海克斯得分排序、推荐装备/过渡小件/鞋子、额度头，或 HTTP 状态码/错误码/截断错误详情/超时信息 |
| `scope: "live-advisor-ui"` | 渲染层按钮点击、结果渲染与界面错误展示事件 |

> 隐私约束：以上所有日志均经过脱敏摘要，绝不写入明文 `hx_live_*` Key、`Authorization` 头、`PUUID`、`Riot ID`、召唤师名称或对局 `gameId`。

### 6.1 实战日志 Demo

[下载脱敏 JSON 样例](./demos/live-match-advisor-2026-12-09.json)。`clientRuns` 汇总 2026 年 12 月 9 日的客户端实测，时间为北京时间。样例保留公开英雄 ID、快照计数、请求耗时和结果摘要。

| 时间 | 快照 | 请求结果 |
| --- | --- | --- |
| 20:17:43 | 亚索回退快照，缺少敌我阵容 | 这条快照记录未关联到分析结果 |
| 20:22:40 | 亚索实时快照，4 名队友、5 名敌人 | 8 秒超时，旧版归类为 `network_error` |
| 20:42:33 | 德莱文实时快照，已有 1 个海克斯 | 8 秒超时，`request_timeout` |
| 20:49:10 | 德莱文实时快照，局内 479 秒 | 代理请求 20 秒超时，客户端未收到 HTTP 状态 |
| 20:51:57 | 德莱文实时快照，局内 656 秒 | 代理请求 9.796 秒成功，返回 4 件装备建议 |

`authorizedReplay` 记录用 20:49 那次快照单独发起的一次授权测试，27.234 秒收到完整响应（HTTP 200）。两次请求的耗时说明 20 秒等待上限可能截断正常响应。JSON 样例可离线查看。

20:51 的成功请求发出时，`candidateAugmentCount` 为 0。验证海克斯推荐，请在一轮待选海克斯可见时查看快照计数，线上排名随当前候选一起校验。
