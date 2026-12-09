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
- **纯只读与手动按需触发**：只读取本地 `https://127.0.0.1:2999/liveclientdata/allgamedata`、腾讯海克斯日志与本地 OCR 识别状态，不执行任何 LCU 写操作；免费/个人 Key 轨道采用**手动点击触发**（每次 `2 credits`），不做后台静默轮询以免消耗用户额度或触发限流。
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
| IPC 契约 | `src/shared/ipc-contract.ts` | 新增 `ElectronAPI['liveAdvisor']` 5 个类型化桥接方法 |
| 主进程服务 | `src/main/services/live-advisor/api-key-store.ts` | API Key 格式校验、`safeStorage` 加密存取与脱敏输出 |
| 主进程服务 | `src/main/services/live-advisor/live-snapshot.ts` | 解析 LiveClient `allgamedata` + 实时海克斯状态为匿名请求体 |
| 主进程服务 | `src/main/services/live-advisor/advisor-client.ts` | 调用 `POST /api/v1/{locale}/advise`、解析额度头与错误归一化 |
| 主进程服务 | `src/main/services/live-advisor/diagnostics.ts` | 脱敏日志摘要工具（完整匿名入参、快照诊断与分析结果结构化摘要） |
| 主进程服务 | `src/main/services/live-advisor/service.ts` | 编排采集、缓存最近结果、离线示例快照连通测试与全链路 `INFO` 日志 |
| 主进程 IPC | `src/main/services/live-advisor/ipc-handlers.ts` | 通过 `trustedIpcMain` 注册 5 个受信任 IPC 通道 |
| 渲染层配置 | `src/renderer/components/LiveAdvisorConfig.vue` | 主窗口个人 API Key 配置、打开控制台领 Key、一键连通测试 |
| 渲染层局内 | `src/renderer/components/LiveAdvisorPanel.vue` + `live-advisor/LiveAdvisorResult.vue` | 英雄详情窗「实时决策」Tab 面板（窄侧边栏保持原 2 Tab） |
| 渲染层多语言 | `src/renderer/i18n/live-advisor.ts` | 完整的 `zh-CN`、`en-US`、`zh-TW` 三语词条 |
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
- **`myAugments`**：在国服腾讯日志源触发 `selection-completed` 时记录本局已选海克斯 ID（新开局/退出 `InProgress` 时自动重置），并与 LiveClient 如有暴露的海克斯 ID 合并去重（最多 4 个）。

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
| `503 advisor_rate_limit_unavailable` | `service_unavailable` | 提示限流服务短暂繁忙，本次未扣额度，稍后重试 |
| 网络错误 / 超时 | `network_error` | 提示检查网络或代理设置，本次未扣本地状态 |

---

## 5. 本地验证与开发测试

```bash
# 运行实时决策模块单元测试
npx vitest run tests/unit/live-advisor.test.ts

# 全量校验（提交前必跑）
npm run test:unit
npm run lint
npm run type-check
npm run build
```

实机联调步骤：
1. 启动 `npm run dev`，在主窗口「实时对局决策」卡片填入你在 `https://data.dtodo.cn/developer.html` 获取的 `hx_live_*` 个人 Key 并点击保存。
2. 点击「测试连接」确认接口返回 `200`、延迟与剩余额度。
3. 进入一局海克斯大乱斗，在英雄详情窗切换到「实时决策」Tab，在选海克斯或回家买装备时点击「分析当前局势」，核对敌我阵容识别、候选海克斯加权排序与下一件对策装推荐。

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
