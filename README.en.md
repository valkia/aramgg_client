<h1 align="center">ARAMGG Assistant for ARAM Mayhem</h1>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <strong>English</strong> · <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><img src="https://img.shields.io/github/v/release/valkia/aramgg_client?style=flat-square&color=c8a96a&label=release" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-111923?style=flat-square&logo=windows11&logoColor=f4ecdc" alt="Windows x64" />
  <img src="https://img.shields.io/badge/macOS%2014%2B-Apple%20silicon-111923?style=flat-square&logo=apple&logoColor=f4ecdc" alt="macOS 14 or later on Apple silicon" />
  <img src="https://img.shields.io/badge/UI-zh--CN%20%7C%20en--US%20%7C%20zh--TW%20%7C%20ko--KR%20%7C%20zh--MY-c29c6d?style=flat-square" alt="Simplified Chinese, English, Traditional Chinese, Korean, and Simplified Chinese (Malaysia)" />
  <a href="#star-history"><img src="https://img.shields.io/github/stars/valkia/aramgg_client?style=flat-square&logo=github&color=c8a96a&label=Stars" alt="GitHub star count. Click to view star history." /></a>
</p>

<p align="center">
  A League of Legends desktop companion for comparing bench picks, checking Augment win rates and builds, and reviewing your match.
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><strong>Download for Windows / Mac</strong></a>
  ·
  <a href="https://aramgg.com/en">Champion tier list</a>
  ·
  <a href="https://aramgg.com/en/api"><strong>ARAMGG Data API</strong></a>
  ·
  <a href="https://data.dtodo.cn/developer.html?locale=en">Get an API key</a>
  ·
  <a href="#support-the-project">❤️ Support the project</a>
</p>

The **ARAMGG Data API** supplies champion rankings, Augment stats, and builds. **No API key is required** to view these stats or recognize Augments locally. For advice tailored to the teams and items in your match, you can enable Live Match Advisor.

<p align="center">
  <img src="./docs/aramgg-in-game-preview.png" width="100%" alt="Three Augment choices with matching stats above each card and a champion-specific recommendation panel on the right" />
  <br />
  <sub>An earlier version showing three choices. The current overlay supports both three and four cards in their on-screen order.</sub>
</p>

## Install and play

Choose your file under **Assets** in the [latest GitHub release](https://github.com/valkia/aramgg_client/releases/latest) or visit the [download page](https://aramgg.com/en/client).

| System | File | First launch |
| --- | --- | --- |
| Windows x64 | `aramgg_client.Setup.*.exe` | Run the installer, then start ARAMGG and the League client. |
| macOS 14+ on Apple silicon | `ARAMGG-Mac-*-arm64.zip` | Unzip the app into Applications. Grant Screen Recording permission, restart ARAMGG, and set League to Borderless or Windowed mode. |

The Mac port by **ironieser** is ad-hoc signed and has not been notarized by Apple. The optional hold-Tab guide also needs Input Monitoring permission. See the [macOS setup guide](./docs/MACOS.md).

ARAMGG automatically detects the running League client (LCU). If detection fails, set the game directory in **Settings** or see [LCU troubleshooting](./docs/LCU_TROUBLESHOOTING.md).

- **Before a match**, search **Champions** for tiers, win rates, pick rates, and builds. Once the data is available locally, you can browse without starting League.
- **In champion select**, compare your champion with every available bench option in the champion detail window. Recommendations are read-only. You control picks, swaps, locks, and trades.
- **In game**, check the stats above each Augment card and browse other Augments and builds in the side panel. Open **Home → In-game quick guide** for core items and skill order.
- **After the match**, open **History** for results, KDA, Augments, and final items. **Home → Last match review** lets you compare live advice with your actual choices.

In **Settings**, you can toggle the top overlay and side panel separately. Enabling automatic item configuration writes the recommended build to the in-game shop as an item set.

## ARAM Mayhem year in review

Sign in to the League client and open **Home → Mayhem Rewind**. **Recap** shows your games played, win rate, and most-played champion. Switch to **Match wall** to see each win and loss as a square.

Which Augments and items did Jinx use to get 32 kills in the example below? The **Best** card shows the full build. Open **Fun** to see how many “?” pings you sent, how many snowballs you landed, and how long you spent waiting to respawn.

<p align="center">
  <img src="./docs/assets/year-in-review/en-US-overview.png" width="32%" alt="Recap showing 353 games, a 57.2% win rate, and Ahri as the most-played champion" />
  <img src="./docs/assets/year-in-review/en-US-highlight.png" width="32%" alt="Best game showing a 32/7/24 Jinx win with the Augments and items used" />
  <img src="./docs/assets/year-in-review/en-US-extras.png" width="32%" alt="Fun stats showing 230 question mark pings, 2,590 snowballs landed, and 20 hours and 6 minutes spent waiting to respawn" />
  <br />
  <sub>These screenshots use sample data. Rewind counts completed games available locally or through the League client and excludes remakes.</sub>
</p>

Cards hide player names by default. Pick a card to copy the poster, save the image, or copy the caption for sharing.

## Star history

<p align="center">
  <a href="https://www.star-history.com/?repos=valkia%2Faramgg_client&type=date&legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&theme=dark&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <img src="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" alt="aramgg_client star history chart" width="900" />
    </picture>
  </a>
</p>

## Support the project

If ARAMGG helps you, give the project a star on GitHub or support its development through WeChat Pay or Alipay.

<p align="center">
  <img src="./docs/assets/support/wechat.jpg" alt="WeChat support QR code" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/assets/support/alipay.jpg" alt="Alipay support QR code" width="220" />
</p>

## Where do the stats come from?

| What you see | Source |
| --- | --- |
| Champion tiers, win rates, pick rates, and the default Augment order for each champion | Tencent’s public stats for the Chinese servers. Open **Champions → Statistics and sources** to check the date and region. |
| Win rates for champion–Augment pairs, individual item stats, and Augment combinations | ARAMGG aggregates completed matches uploaded by clients across regions. |
| The teams, items, and Augment choices in your match | ARAMGG reads the local LCU and Live Client Data APIs and uses PaddleOCR on your computer to recognize card titles. On Windows, the Tencent client’s local logs can also supply offered and selected Augments. |
| Personal results in **History** | ARAMGG uses the League client’s authorized read-only match history service (SGP) to look up ARAM Mayhem games for the signed-in account. |

**Why can the top-ranked Augment have a lower win rate than the runner-up?** The default ranking and win rate use different samples. An Augment may already have a rank in China while ARAMGG still has too few games to show a win rate for that champion.

ARAMGG loads bundled or cached data first, then downloads and verifies updates in the background. Check **Settings → Data version** for the active dataset. The interface and data switch together between English, Simplified Chinese, Traditional Chinese, Korean, and Simplified Chinese (Malaysia). New installations default to Korean when it is the first system language. Existing preferences are preserved.

OCR follows the game language reported by the LCU, falling back to the selected app language. The bundled [Korean PP-OCRv5 model](./resources/paddleocr/rec-ko/README.md) reads each title in place for both three and four cards.

**Match history uploads** work independently of your API key. When the server enables collection, the official Windows build uploads eligible completed matches to ARAMGG. These records can include participants’ PUUIDs and Riot IDs. See the [match history upload specification](./docs/MATCH_HISTORY_UPLOAD_API.md).

### Live Match Advisor (optional)

Get a personal API key from the [developer console](https://data.dtodo.cn/developer.html?locale=en) and save it under **Home → Live Match Advisor**. When you die or a new set of Augments appears, ARAMGG automatically requests advice on what to pick or buy next. Each successful analysis costs **3 credits**. See the [API platform](https://aramgg.com/en/api) for quotas.

The advisor sends champion, item, and Augment IDs along with match stats such as gold, game time, and kill difference. It excludes player names, PUUIDs, and match IDs.

## Use ARAMGG data in your own project

The [ARAMGG Data API platform](https://aramgg.com/en/api) offers a REST API and a read-only MCP server for looking up champions, Augments, and builds. This request reads the [public configuration](https://data.dtodo.cn/api/v1/en/config.json) without a key or credit charge.

```bash
curl -fsSL 'https://data.dtodo.cn/api/v1/en/config.json'
```

Use the returned `dataVersion` to decide when to refresh your cache. For protected endpoints such as champion details, [get a personal key](https://data.dtodo.cn/developer.html?locale=en) and consult the [API reference](https://data.dtodo.cn/api/v1/en/docs/cf-data-api.md).

## License and contributions

Original client code that the maintainers have the right to license is available under [MPL-2.0](./LICENSE), including for commercial use. **External contributions in four earlier PRs are excluded pending permission.** Check the [scope, exceptions and corresponding source](./LICENSING.md) before redistributing a build.

[Contributing](./CONTRIBUTING.md) · [Third-party notices](./THIRD_PARTY_NOTICES.md) · [Branding](./TRADEMARK.md) · [API terms](./API_TERMS.md)

## Develop locally

Use Node.js `22.18.0` and npm 10 to match CI. On macOS, install Xcode Command Line Tools as well.

```bash
git clone https://github.com/valkia/aramgg_client.git
cd aramgg_client
npm ci
npm run prepare:client-data
npm run dev
```

`prepare:client-data` downloads and verifies data for all five client locales. Run these checks before submitting changes.

```bash
npm run test:unit
npm run test:augment-ocr
npm run lint
npm run type-check
npm run build
```

The app uses Electron, Vue 3, electron-vite, TypeScript, and PaddleOCR. The main process, preload bridge, UI, and shared types live in `src/main/`, `src/preload/`, `src/renderer/`, and `src/shared/` respectively. Tests live in `tests/unit/` and `tests/electron/`.

## Documentation

- [Feedback and logs](./docs/FEEDBACK.md) · [Performance diagnostics](./docs/PERFORMANCE_DIAGNOSTICS.md) · [LCU troubleshooting](./docs/LCU_TROUBLESHOOTING.md)
- [Architecture](./COMPLETE_ARCHITECTURE.md) · [Data distribution](./docs/client-api-strategy.md) · [Champion select](./docs/ARAM_LCU_READONLY_RECOMMENDATION_PROGRESS.md) · [TypeScript conventions](./docs/TYPESCRIPT_INTEGRATION.md)
- [App updates](./docs/ELECTRON_APP_UPDATE_STRATEGY.md) · [Packaged app smoke tests](./docs/RELEASE_WINDOW_SMOKE.md)

<details>
<summary><strong>Release and quality checks for maintainers</strong></summary>

The [release workflow](./.github/workflows/release-windows.yml) runs lint, type checks, and unit tests on Windows and Apple silicon Macs. It packages each app, verifies all five datasets, and checks that the packaged app starts. The Mac job also runs an OCR fixture. Only the official Windows build receives the production match history upload configuration.

Run one of `npm run release:patch`, `npm run release:minor`, or `npm run release:major` to create the version commit and annotated tag, then run `npm run release:push`. Once checks pass, the workflow publishes the GitHub release and marks it as Latest.

If dependencies or the lockfile changed, verify the lockfile with npm 10 before publishing.

```bash
npx -p npm@10 npm ci --ignore-scripts
```

When promoting a new version to production clients, update `client.latestVersion`, `client.downloadUrl`, and the release notes in the remote `/api/client/v1/config` response. Leave this configuration unchanged for GitHub-only releases. Keep `client.autoUpdateEnabled` off until the complete update path has been verified.

</details>
