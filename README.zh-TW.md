<h1 align="center">ARAMGG 助手 · 隨機單中：大混戰</h1>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>繁體中文</strong> · <a href="./README.en.md">English</a> · <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><img src="https://img.shields.io/github/v/release/valkia/aramgg_client?style=flat-square&color=c8a96a&label=release" alt="最新版本" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-111923?style=flat-square&logo=windows11&logoColor=f4ecdc" alt="Windows x64" />
  <img src="https://img.shields.io/badge/macOS%2014%2B-Apple%20silicon-111923?style=flat-square&logo=apple&logoColor=f4ecdc" alt="macOS 14 以上版本，搭載 Apple 晶片" />
  <img src="https://img.shields.io/badge/UI-zh--CN%20%7C%20en--US%20%7C%20zh--TW%20%7C%20ko--KR%20%7C%20zh--MY-c29c6d?style=flat-square" alt="支援簡體中文、英文、繁體中文、韓文及簡體中文（馬來西亞）" />
  <a href="#star-趨勢"><img src="https://img.shields.io/github/stars/valkia/aramgg_client?style=flat-square&logo=github&color=c8a96a&label=Stars" alt="GitHub Star 數量，點選查看趨勢" /></a>
</p>

<p align="center">
  《英雄聯盟》桌面助手。選角時比較候補英雄，對戰中查增幅裝置勝率和出裝，賽後回顧每一輪的選擇。
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><strong>下載 Windows / Mac 版</strong></a>
  ·
  <a href="https://aramgg.com/zh-TW">網頁版英雄榜</a>
  ·
  <a href="https://aramgg.com/zh-TW/api"><strong>ARAMGG 資料 API 平台</strong></a>
  ·
  <a href="https://data.dtodo.cn/developer.html?locale=zh-TW">申請 API Key</a>
  ·
  <a href="#支持專案">❤️ 支持專案</a>
</p>

英雄榜、增幅裝置統計和出裝資料由 **ARAMGG Data API** 提供。查詢統計資料和在電腦上辨識增幅裝置都**不需要 API Key**。想根據雙方陣容和目前裝備取得建議，可以開啟「即時對局決策」。

<p align="center">
  <img src="./docs/aramgg-in-game-preview.png" width="100%" alt="三選一畫面，上方浮窗對應各張增幅裝置卡片，右側列出目前英雄的增幅裝置與出裝建議" />
  <br />
  <sub>這是早期簡體中文版的畫面。目前支援三選一和四選一，浮窗依遊戲內的卡片順序排列。</sub>
</p>

## 安裝與使用

前往[官網下載頁](https://aramgg.com/zh-TW/client)，或在 [GitHub 最新版本](https://github.com/valkia/aramgg_client/releases/latest)的 **Assets** 中選擇適合的檔案。

| 系統 | 下載檔案 | 首次使用 |
| --- | --- | --- |
| Windows x64 | `aramgg_client.Setup.*.exe` | 執行安裝程式，再啟動助手和《英雄聯盟》用戶端。 |
| macOS 14 以上版本（Apple 晶片） | `ARAMGG-Mac-*-arm64.zip` | 解壓縮後將 App 移到「應用程式」。允許螢幕錄製並重新啟動助手，將遊戲設為無邊框或視窗模式。 |

Mac 版由 **ironieser** 貢獻，採用臨時簽章，尚未通過 Apple 公證。若要按住 Tab 查看攻略，還需允許「輸入監控」。詳見 [macOS 安裝與權限說明（英文）](./docs/MACOS.md)。

若要切換成繁體中文，請點選首頁的齒輪圖示，在設定頁面上方的語言選單中選擇 **繁體中文**。資料準備好後，介面和資料會一起切換。

助手會自動連線至執行中的《英雄聯盟》用戶端（LCU）。若連線失敗，再到「設定」指定遊戲目錄，或參閱 [LCU 連線疑難排解](./docs/LCU_TROUBLESHOOTING.md)。

- **賽前**，到「英雄榜」查詢英雄梯隊、勝率、登場率和出裝。電腦上已有資料時，沒開遊戲也能查。
- **選角時**，在英雄詳細資料視窗比較目前英雄與所有可用的候補英雄。助手只提供建議，換角、鎖定和接受交換都由你決定。
- **對戰中**，在卡片上方查看統計，到右側面板查其他增幅裝置和出裝。按住 Tab 可查看核心裝備和技能點法。
- **賽後**，到「戰績」查看勝負、KDA、增幅裝置和最終裝備。開啟「首頁 → 最近一局回顧」，就能對照當時的建議和實際選擇。

「設定」可分別開關上方浮窗和右側面板。開啟「預設設定目前英雄裝備」後，助手會將建議出裝寫入遊戲商店的推薦頁面。

## 隨機單中：大混戰年度回顧

登入《英雄聯盟》用戶端，開啟 **首頁 → 年度大混戰回顧**。在「總覽」看看這一年打了幾場、勝率多少、最常玩哪位英雄。切換到「戰績牆」，每一格代表一場對戰的勝負。

吉茵珂絲拿下 32 殺的那場，選了哪些增幅裝置、出了什麼裝？翻到「精彩」就能看到。想知道自己打了幾個問號、雪球命中幾次，或是花了多久等重生，就看「趣味」。

<p align="center">
  <img src="./docs/assets/year-in-review/zh-TW-overview.png" width="32%" alt="年度總覽，共 353 場、勝率 57.2%，最常使用的英雄是阿璃" />
  <img src="./docs/assets/year-in-review/zh-TW-highlight.png" width="32%" alt="精彩對戰，吉茵珂絲以 32/7/24 獲勝，卡片列出該場的增幅裝置與裝備" />
  <img src="./docs/assets/year-in-review/zh-TW-extras.png" width="32%" alt="趣味報告，打了 230 個問號、雪球命中 2,590 次、等重生共 20 小時 6 分鐘" />
  <br />
  <sub>畫面使用範例戰績。年度回顧只統計本機或遊戲用戶端可查到的已完成對戰，不含重開的場次。</sub>
</p>

海報預設隱藏暱稱。選好卡片後，可以複製海報、儲存圖片或複製分享文案。

## Star 趨勢

<p align="center">
  <a href="https://www.star-history.com/?repos=valkia%2Faramgg_client&type=date&legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&theme=dark&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <img src="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" alt="aramgg_client Star 趨勢" width="900" />
    </picture>
  </a>
</p>

## 支持專案

如果 ARAMGG 對你有幫助，歡迎到 GitHub 給專案一顆星，或透過微信、支付寶支持後續開發與維護。

<p align="center">
  <img src="./docs/assets/support/wechat.jpg" alt="微信贊助 QR Code" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/assets/support/alipay.jpg" alt="支付寶贊助 QR Code" width="220" />
</p>

## 勝率和推薦資料從哪裡來？

| 畫面上的資料 | 來源 |
| --- | --- |
| 英雄梯隊、勝率、登場率及各英雄的增幅裝置預設排序 | 騰訊中國大陸伺服器的公開統計。可到「英雄榜 → 統計口徑與來源」確認統計日期和地區。 |
| 英雄搭配特定增幅裝置的勝率、單件裝備和增幅裝置組合統計 | ARAMGG 彙整各地區用戶端上傳的已完成對戰。 |
| 本場陣容、裝備和候選增幅裝置 | 助手透過本機 LCU 和 Live Client Data API 讀取對戰狀態，再以 PaddleOCR 在本機辨識卡片標題。Windows 上的騰訊版用戶端也可從遊戲紀錄檔取得候選和已選的增幅裝置。 |
| 「戰績」中的個人紀錄 | 助手透過《英雄聯盟》用戶端授權的唯讀戰績服務（SGP），查詢目前登入帳號的大混戰戰績。 |

**為什麼排第一的增幅裝置，勝率可能比第二名低？** 預設排名和勝率採用不同的樣本。某個增幅裝置在騰訊的統計中已有排名，ARAMGG 收集到的搭配場次仍可能不足，這時就不會顯示勝率。

助手會優先使用內建或已快取的資料，在背景下載並驗證更新。可到「設定 → 資料版本」查看目前版本。介面和資料會一起切換，支援繁體中文、簡體中文、英文、韓文和簡體中文（馬來西亞）。

卡片辨識會優先採用 LCU 回報的遊戲語言，無法取得時才使用助手的語言設定。三張或四張卡片都會依原本的位置辨識。

**戰績上傳**與個人 API Key 無關。伺服器啟用收集功能時，官方 Windows 版會上傳符合條件的已完成對戰，資料可能包含參與者的 PUUID 和 Riot ID。詳見[戰績上傳欄位與範圍](./docs/MATCH_HISTORY_UPLOAD_API.md)。

### 即時對局決策（選用）

到[開發者後台](https://data.dtodo.cn/developer.html?locale=zh-TW)申請個人 API Key，在「首頁 → 即時對局決策」輸入並儲存。當英雄陣亡或新一輪增幅裝置出現時，助手會自動請求線上分析，提供選卡和下一件裝備的建議。每次成功分析消耗 **3 credits**，額度規則請見 [API 平台](https://aramgg.com/zh-TW/api)。

分析會傳送英雄、裝備和增幅裝置的 ID，以及金幣、對戰時間和雙方擊殺數差距等資訊。傳送的資料不含玩家名稱、PUUID 或對戰 ID。

## 在自己的專案中使用 ARAMGG 資料

[ARAMGG 資料 API 平台](https://aramgg.com/zh-TW/api)提供 REST API 和唯讀 MCP 服務，可查詢英雄、增幅裝置與出裝。下列指令可讀取[公開設定](https://data.dtodo.cn/api/v1/zh-TW/config.json)，不需要 API Key，也不消耗額度。

```bash
curl -fsSL 'https://data.dtodo.cn/api/v1/zh-TW/config.json'
```

可依回傳的 `dataVersion` 判斷是否需要更新快取。查詢英雄詳細資料等受保護的端點前，請先[申請個人金鑰](https://data.dtodo.cn/developer.html?locale=zh-TW)，並參閱 [API 文件與欄位說明](https://data.dtodo.cn/api/v1/zh-TW/docs/cf-data-api.md)。

## 授權與貢獻

維護者有權授權的用戶端原創程式碼採用 [MPL-2.0](./LICENSE)，允許商業使用。**4 個早期 PR 的外部原創貢獻尚未確認授權，明確排除在本次授權之外。** 再散布前請查閱[適用範圍、例外與對應原始碼](./LICENSING.md)。

[貢獻指南](./CONTRIBUTING.md) · [第三方聲明](./THIRD_PARTY_NOTICES.md) · [品牌使用](./TRADEMARK.md) · [API 服務條款](./API_TERMS.md)

## 開發與技術文件

- [本機開發、建置與測試（英文）](./README.en.md#develop-locally) · [技術文件與發行流程（英文）](./README.en.md#documentation)
- [意見回饋與記錄檔](./docs/FEEDBACK.md) · [效能與發熱問題排查](./docs/PERFORMANCE_DIAGNOSTICS.md) · [LCU 連線疑難排解](./docs/LCU_TROUBLESHOOTING.md)
