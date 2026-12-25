# ARAMGG 主站国服战绩查询调研

2026 年 12 月 25 日 · 方案评估与离线验证，尚未接入主站

目标是让网页访客只填游戏名、编号和大区，无需登录游戏客户端、安装助手或扫码。对已经收录且允许展示的海克斯大乱斗战绩，主站增加私有玩家索引后就能离线查询。要查从未收录的玩家、刚结束的对局或其他模式，还需要一个允许按玩家查询并在网页展示结果的数据源。

## 公开项目

| 项目 | 已核实的做法 | 适用范围 |
| --- | --- | --- |
| [AramHex 报告](https://aramhex.com/report/)与[公开数据](https://github.com/czgreat/aramhex-data/blob/main/README.md#L3-L9) | 通过完整游戏 ID 查报告，以最近约一千把全模式中的海斗战绩生成报告。仅凭 ID 可看状态和分享版。 | 公开数据只有聚合统计，未找到报告后台源码，无法确认它如何取得个人战绩。 |
| [LOL_MatchHistory_API 入口](https://github.com/YQingYuQWQ/LOL_MatchHistory_API/blob/52885dae223c8d6b8363dcc612ebbc393122da58/src/main/java/com/controller/MatchHistoryController.java#L23-L31)与[查询服务](https://github.com/YQingYuQWQ/LOL_MatchHistory_API/blob/52885dae223c8d6b8363dcc612ebbc393122da58/src/main/java/com/service/impl/GetPlayerMatchHistoryServiceImpl.java#L37-L66) | 接收大区、游戏名、编号，解析玩家稳定标识 PUUID，再按大区查询战绩。 | 依赖游戏客户端及 SGP 战绩服务。这是较早的实现，未实测目前可用性。 |
| [联盟星枢接入说明](https://github.com/horizoe10/astrbot_plugin_league_starhub/blob/main/README.md#L227-L259)与[账号解析代码](https://github.com/horizoe10/astrbot_plugin_league_starhub/blob/main/lolhelper/cn.py#L320-L389) | 查询人与提供数据的一端可以分离。后者使用登录中的国服客户端，或另行登录 WeGame。 | 作者说明两者都属于非官方开放服务。WeGame 存在登录过期、战绩隐藏等限制，还需验证是否提供海克斯字段。 |
| [OBGG 产品说明](https://github.com/lishuaijun/obgg/blob/218b865d8e35c92af3f203b75861cd01ef42674b/README.md#L21-L56) | 访客输入大区和昵称加编号，作者说明云端代查依赖桌面端上传的登录令牌。 | 未见服务端源码。ARAMGG 保持现有凭据隔离，不采用此做法。 |

[Riot 公布的 LoL 路由列表](https://developer.riotgames.com/docs/lol#routing-values)没有列出中国大陆平台，[客户端接口](https://developer.riotgames.com/docs/lol#league-client-api)也缺少正式支持。本次没有查到可直接供主站代查国服个人战绩的腾讯官方开放接口。合作授权渠道仍待确认。

## 现有数据能做什么

- 客户端[后台采集](../src/main/services/match-history/local-match-history-service.ts)覆盖本人和部分同场玩家。[实时查询](../src/main/services/match-history/sgp-match-history-service.ts)依赖本机游戏登录态。[上传协议](MATCH_HISTORY_UPLOAD_API.md)明确排除游戏登录凭据。普通用户电脑不承担网站查询任务。
- 主站仓库 `lol-hextech` 的 `docs/cloudflare-match-history.md` 规定只收录 KIWI、队列 2400、地图 12。私有原始批次可以包含名字、编号和 PUUID，字段可能缺失。身份信息不能通过公开接口读取。`docs/match-history-incremental-state.md` 所述精简账本保留统计和去重信息，公开胜率表无法还原个人历史。
- 主站本地 `.private/match-history-compact-16.24/summary/summary.current` 在 12 月 20 日生成的 26.24 补丁快照共 2,199,630 把，其中国服七个大区共 2,125,826 把。所有区服的 6,510,674 个玩家标识中，收录把数中位数为 2，把数达到 10 的有 469,938 个，约 7.22%。这些数字仅描述该快照中出现过的玩家，无法据此推算国服查询命中率或全年覆盖率。

## 离线验证与下一步

用[三把脱敏样本](samples/match-history-upload.real-sanitized.json)的战绩结构，人工填入虚构身份和改名关系。内存 SQLite 按大区、游戏名和字符串编号查找玩家标识，再按大区和标识取出对局，交给[年度统计](../src/main/services/match-history/year-in-review.ts)。没有查询真实账号或连接国服。

| 验证项 | 结果 |
| --- | --- |
| 同一模拟玩家改名 | 合并三把，共 3,024 秒，胜场与样本一致 |
| 重复入库、跨区同名同编号 | 重复只算一次，另一区独立返回一把 |
| 编号前导零、陌生 ID、未收录区服 | 不误匹配，返回未收录 |
| 同区同名同编号对应多个标识 | 拒绝合并，避免把旧昵称持有者的战绩归给别人 |
| 在线数据源不可用 | 统计标记为部分战绩 |

建议先确认上游授权范围，再用自愿测试账号验证从未收录、跨区、改名、隐藏战绩和近期新增对局。对照本人记录逐把核对时间范围、延迟、海克斯字段和能否翻到年初。根据结果决定提供近期战绩还是完整年报。

若建设私有索引，应先核实原始批次的可恢复范围与用途授权，按大区和对局编号去重，记录覆盖时间和最近更新时间。昵称和编号不能证明本人身份，公开版本只展示允许分享的汇总，默认隐藏同场玩家昵称。区分未收录、身份歧义、禁止查看和临时失败。未收录不能写成零把，只有片段时避免宣称全年最高纪录。
