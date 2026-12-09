# 实时决策支持第五个已选海克斯

海克斯大乱斗一局可以选到五个海克斯。实时决策的 `myAugments` 应按选择顺序保留最多五个不同的已选 ID，供候选海克斯和装备推荐评分使用。当前一轮的 `candidateAugments` 继续支持三选一和四选一。

## 实战记录

2026 年 12 月 9 日的崔斯特对局中，19:49:58 选中第 5 个海克斯「反冲」（`3075`）。实时决策日志中的 `myAugments` 随即变成 `[3051, 2062, 1048, 3075]`，第 1 个「超凡邪恶」（`1390`）被移除。赛后统计在 19:53:35 确认了完整的选择顺序 `[1390, 3051, 2062, 1048, 3075]`。本局日志记录了客户端丢失首项的过程，后端的截断由下方代码路径确认。

## 客户端和后端的截断点

| 位置 | 原行为 | 五个已选海克斯的处理 |
| --- | --- | --- |
| 客户端会话记录 | 腾讯日志每确认一次选择，客户端只保留最近 4 个 ID。 | 保留最近 5 个有效且去重的 ID。对局结束后清空记录。 [会话记录](../src/main/auto-screenshot-service.ts) |
| 客户端请求快照 | 快照读取和构建 `myAugments` 时还有 4 个的上限。 | 实时快照和降级快照都保留最多 5 个，并原样交给分析请求。 [快照构建](../src/main/services/live-advisor/live-snapshot.ts) |
| 数据 API 评分 | `runMatchAdvisor()` 通过 `toArray(input.myAugments, 4)` 读取前 4 个 ID。分析可成功返回，但第五项没有参与评分。 | 将已选上限设为 5，再解析 ID 并交给海克斯和装备评分。代码位于 `lol-haikesi` 的 `cf-data-api/edge-functions/_lib/advisor/engine.js`。 |
| MCP 工具定义 | `recommend_match_decision` 的 `myAugments.maxItems` 为 4。 | 将工具定义改为 5，与 REST 评分共用同一个已选上限。代码位于 `cf-data-api/edge-functions/_lib/mcp/tools.js`。 |

## 验收方法

1. 依次模拟 `1390`、`3051`、`2062`、`1048`、`3075` 的选择事件。断言写入 `myAugments` 的五个 ID 与输入顺序完全一致，重复事件保持列表原样，对局结束后列表清空。 [客户端回归用例](../tests/unit/auto-screenshot-service-lifecycle.test.ts)
2. 在后端 `cf-data-api/scripts/runtime-tests/advisor-regressions.test.mjs` 的固定数据夹具中，把已选列表设为 `[1390, 3051, 2062, 1058, 3078]`，让候选 `3048` 与已选 `1058`、`3078` 命中三件套。断言返回该组合的 `matchedTrios` 和夹具胜率 `83.08%`，验证第 5 个 ID 实际参与评分。
3. 联调时在第五次选择后手动分析，检查 `[live-advisor] analyze request start` 中的 `request.myAugments` 和服务端评分结果。线上完整支持取决于客户端和数据 API 都发布相应修改。
