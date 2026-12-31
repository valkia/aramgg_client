<h1 align="center">ARAMGG 助手 · 海克斯大乱斗</h1>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><img src="https://img.shields.io/github/v/release/valkia/aramgg_client?style=flat-square&color=c8a96a&label=release" alt="最新版本" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-111923?style=flat-square&logo=windows11&logoColor=f4ecdc" alt="Windows x64" />
  <img src="https://img.shields.io/badge/macOS%2014%2B-Apple%20silicon-111923?style=flat-square&logo=apple&logoColor=f4ecdc" alt="macOS 14 及以上，Apple 芯片" />
  <img src="https://img.shields.io/badge/UI-zh--CN%20%7C%20en--US%20%7C%20zh--TW%20%7C%20ko--KR%20%7C%20zh--MY-c29c6d?style=flat-square" alt="支持简体中文、英文、繁体中文、韩文和简体中文（马来西亚）" />
  <a href="#star-趋势"><img src="https://img.shields.io/github/stars/valkia/aramgg_client?style=flat-square&logo=github&color=c8a96a&label=Stars" alt="GitHub Star 数量，点击查看趋势" /></a>
</p>

<p align="center">
  《英雄联盟》桌面助手，选人时比较备选英雄，局内查海克斯胜率和出装，赛后回看自己的选择。
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><strong>下载 Windows / Mac 版</strong></a>
  ·
  <a href="https://aramgg.com/zh-CN">网页版英雄榜</a>
  ·
  <a href="https://aramgg.com/zh-CN/api"><strong>ARAMGG 数据 API 平台</strong></a>
  ·
  <a href="https://data.dtodo.cn/developer.html?locale=zh-CN">申请 API Key</a>
  ·
  <a href="#支持项目">❤️ 支持项目</a>
</p>

英雄榜、海克斯统计和出装数据由 **ARAMGG Data API** 提供。查数据和本地识别海克斯都**无需 API Key**。如果想按本局阵容和装备获取建议，可以开启实时对局决策。

<p align="center">
  <img src="./docs/aramgg-in-game-preview.png" width="100%" alt="三选一示例，顶部浮窗与游戏卡位一一对应，右侧展示当前英雄的海克斯和出装推荐" />
  <br />
  <sub>早期版本的三选一示例。当前版本支持三选一和四选一，浮窗按游戏内的顺序排列。</sub>
</p>

## 安装与使用

在 [GitHub Releases](https://github.com/valkia/aramgg_client/releases/latest) 的 **Assets** 中选择对应文件，也可以从 [官网下载页](https://aramgg.com/zh-CN/client) 获取安装包。

| 系统 | 下载文件 | 首次使用 |
| --- | --- | --- |
| Windows x64 | `aramgg_client.Setup.*.exe` | 运行安装程序，启动助手和英雄联盟客户端。 |
| macOS 14+（Apple 芯片） | `ARAMGG-Mac-*-arm64.zip` | 解压后将应用放入「应用程序」。授权屏幕录制并重启助手，游戏切换到无边框或窗口模式。 |

Mac 版由 **ironieser** 贡献，采用临时签名，尚未通过 Apple 公证。按住 Tab 查看攻略还需开启「输入监控」，详见 [macOS 安装与权限说明](./docs/MACOS.md)。

助手会自动连接运行中的英雄联盟客户端（LCU）。只有自动连接失败时，才需要在「设置」中指定「游戏目录」，详见 [LCU 排障指南](./docs/LCU_TROUBLESHOOTING.md)。

- **赛前**，在「英雄」里查梯队、胜率、登场率和出装。有本地数据时，没开游戏也能查。
- **选人时**，在英雄详情窗口比较当前英雄和所有可用的备选英雄。选人建议只读取状态，换英雄、锁定和接受交易都由你操作。
- **局内**，顶部浮窗按卡位展示统计，右侧列表可查其他海克斯和出装。打开「主页 → 局内速查」还能查看核心装备和加点顺序。
- **赛后**，在「战绩」查看胜负、KDA、海克斯和终局装备。打开「主页 → 最近一局复盘」可以对照实时建议和实际选择。

「设置」里可以分别开关顶部浮窗和右侧列表。开启「默认配置当前英雄装备」后，助手会把推荐出装写入游戏商店的推荐装备页。

## 海克斯大乱斗年终总结

登录英雄联盟客户端，打开 **主页 → 年度海克斯鉴定**。「汇总」里能看到这一年打了多少把、胜率如何、最常玩谁。切换到「战绩墙」，每一格就是一场对局的胜负。

那把 32 杀的金克丝选了哪些海克斯、出了什么装备？翻到「高光」就能看到。想知道这一年发了多少个问号、雪球砸中了多少次、花了多久等复活，就看「趣味」。

<p align="center">
  <img src="./docs/assets/year-in-review/zh-CN-overview.png" width="32%" alt="年度汇总，353 场对局，胜率 57.2%，最常玩阿狸" />
  <img src="./docs/assets/year-in-review/zh-CN-highlight.png" width="32%" alt="高光对局，金克丝打出 32/7/24，卡片列出当局海克斯和装备" />
  <img src="./docs/assets/year-in-review/zh-CN-extras.png" width="32%" alt="趣味报告，全年发了 230 个问号，雪球命中 2,590 次，等复活用了 20 小时 6 分" />
  <br />
  <sub>截图使用示例战绩。年终总结只统计本机和游戏客户端可查的已完成对局，不含重开。</sub>
</p>

海报默认隐藏昵称。选好卡片后，可以直接复制海报、保存图片或复制分享文案。

## Star 趋势

<p align="center">
  <a href="https://www.star-history.com/?repos=valkia%2Faramgg_client&type=date&legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&theme=dark&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <img src="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" alt="aramgg_client Star 趋势图" width="900" />
    </picture>
  </a>
</p>

## 支持项目

如果 ARAMGG 对你有帮助，欢迎在 GitHub 上给项目点个 Star，也可以通过微信或支付宝支持后续开发与维护。

<p align="center">
  <img src="./docs/assets/support/wechat.jpg" alt="微信赞赏码" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/assets/support/alipay.jpg" alt="支付宝收款码" width="220" />
</p>

## 胜率和推荐数据从哪里来？

| 你看到的数据 | 来源 |
| --- | --- |
| 英雄梯队、胜率、登场率和每位英雄的海克斯默认推荐顺序 | 腾讯国服公开统计。在「英雄 → 统计口径与来源」可查看统计日期和区服。 |
| 英雄搭配特定海克斯的胜率、单件装备和海克斯组合统计 | ARAMGG 汇总各区服客户端上传的已结束对局。 |
| 本局阵容、装备和候选海克斯 | 助手通过本机 LCU 和游戏实时数据接口读取对局状态，用 PaddleOCR 在本机识别卡片标题。Windows 国服还可从游戏日志读取候选和已选海克斯。 |
| 「战绩」里的个人记录 | 助手通过英雄联盟客户端授权的只读接口（SGP）查询当前登录账号的海克斯大乱斗战绩。 |

**为什么排第一的海克斯，胜率可能低于第二名？** 默认排名和胜率来自不同样本。同一个海克斯可能已有国服排名，但在 ARAMGG 收集的对局里还没达到展示胜率的最低场次，这时会显示「场次不足」。

助手优先使用内置或已缓存的数据，在后台下载并校验更新。可在「设置 → 数据版本」核对当前版本。切换语言时，界面和数据一起更新，支持简体中文、繁体中文、英文、韩文和简体中文（马来西亚）。首次启动时，系统首选语言为韩语的用户默认使用 한국어，已有语言偏好保持不变。

游戏标题识别优先跟随 LCU 返回的语言，无法获取时使用助手当前语言。韩文使用内置的 [Korean PP-OCRv5](./resources/paddleocr/rec-ko/README.md)，三卡和四卡均按原位置识别。韩语界面仍使用相同来源的统计数据，数据来源与区服以界面标注为准。

**战绩上传**与个人 API Key 无关。当服务端开启采集时，官方 Windows 版会向 ARAMGG 上传符合条件的已结束对局，其中可能包含参与者的 PUUID 和 Riot ID。详见 [战绩上传字段与范围](./docs/MATCH_HISTORY_UPLOAD_API.md)。

### 实时对局决策（可选）

在 [开发者后台](https://data.dtodo.cn/developer.html?locale=zh-CN) 领取个人 API Key，填入「主页 → 实时对局决策」并保存。此后，英雄阵亡或出现新一轮海克斯时，助手会自动请求线上分析，给出本轮选卡和下一件装备建议。每次成功分析消耗 **3 credits**，可在 [API 平台](https://aramgg.com/zh-CN/api) 查看额度规则。

实时分析会发送英雄、装备、海克斯 ID，以及金币、对局时间和击杀差等信息，不含玩家名称、PUUID 或对局 ID。

## 在自己的项目里使用 ARAMGG 数据

[ARAMGG 数据 API 平台](https://aramgg.com/zh-CN/api) 提供 REST API 和只读 MCP 服务，方便网站、机器人和 AI 工具查询英雄、海克斯和出装。下面的请求读取[公开配置](https://data.dtodo.cn/api/v1/zh-CN/config.json)，无需 Key，也不消耗额度。

```bash
curl -fsSL 'https://data.dtodo.cn/api/v1/zh-CN/config.json'
```

可根据返回的 `dataVersion` 判断是否需要刷新缓存。查询英雄详情等受保护接口前，请先[申请个人 Key](https://data.dtodo.cn/developer.html?locale=zh-CN)，并查阅[接口文档与字段说明](https://data.dtodo.cn/api/v1/zh-CN/docs/cf-data-api.md)。

## 许可与贡献

维护者有权授权的客户端原创源码采用 [MPL-2.0](./LICENSE)，允许商用。**4 个历史 PR 的外部原创贡献尚未确认授权，明确排除在本次授权之外。** 再分发前请核对[适用范围、例外和对应源码](./LICENSING.md)。

[贡献指南](./CONTRIBUTING.md) · [第三方声明](./THIRD_PARTY_NOTICES.md) · [品牌使用](./TRADEMARK.md) · [API 服务条款](./API_TERMS.md)

## 本地开发

建议与 CI 保持一致，使用 Node.js `22.18.0` 和 npm 10。macOS 还需安装 Xcode Command Line Tools。

```bash
git clone https://github.com/valkia/aramgg_client.git
cd aramgg_client
npm ci
npm run prepare:client-data
npm run dev
```

`prepare:client-data` 下载并校验五种语言设置对应的客户端数据。提交前运行以下检查。

```bash
npm run test:unit
npm run test:augment-ocr
npm run lint
npm run type-check
npm run build
```

项目使用 Electron、Vue 3、electron-vite、TypeScript 和 PaddleOCR。主进程、预加载桥接、界面和共享类型分别位于 `src/main/`、`src/preload/`、`src/renderer/` 和 `src/shared/`。测试位于 `tests/unit/` 和 `tests/electron/`。

## 文档导航

- [反馈与日志](./docs/FEEDBACK.md) · [性能与发热排查](./docs/PERFORMANCE_DIAGNOSTICS.md) · [LCU 排障](./docs/LCU_TROUBLESHOOTING.md)
- [客户端架构](./COMPLETE_ARCHITECTURE.md) · [数据分发](./docs/client-api-strategy.md) · [选人推荐](./docs/ARAM_LCU_READONLY_RECOMMENDATION_PROGRESS.md) · [TypeScript 开发约定](./docs/TYPESCRIPT_INTEGRATION.md)
- [应用更新](./docs/ELECTRON_APP_UPDATE_STRATEGY.md) · [安装包启动检查](./docs/RELEASE_WINDOW_SMOKE.md)

<details>
<summary><strong>维护者发布与质量检查</strong></summary>

[发布工作流](./.github/workflows/release-windows.yml) 在 Windows 和 Apple 芯片 Mac 上运行 lint、类型检查和单元测试，再打包并验证五套语言数据及应用启动。Mac 还会运行 OCR 样本检查。只有官方 Windows 构建会注入生产战绩上传配置。

根据版本变更选择 `npm run release:patch`、`npm run release:minor` 或 `npm run release:major` 创建版本提交和附注标签，再运行 `npm run release:push`。工作流验证通过后会将这次 GitHub Release 标记为 Latest。

如果依赖或锁文件有变更，发布前先用 npm 10 验证锁文件。

```bash
npx -p npm@10 npm ci --ignore-scripts
```

向线上客户端推广新版本时，更新远端 `/api/client/v1/config` 中的 `client.latestVersion`、`client.downloadUrl` 和更新日志。仅发布到 GitHub 时不修改此配置。Windows 发版全程保留 `client.autoUpdateEnabled: true` 和原更新目录，按[更新验收清单](docs/ELECTRON_APP_UPDATE_STRATEGY.md#测试清单)验证旧版升级。Mac 继续手动更新。

</details>

## 友情链接

- [LINUX DO](https://linux.do/)
