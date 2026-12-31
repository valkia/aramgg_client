<h1 align="center">ARAMGG 도우미 · 무작위 총력전: 아수라장</h1>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.en.md">English</a> · <strong>한국어</strong>
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><img src="https://img.shields.io/github/v/release/valkia/aramgg_client?style=flat-square&color=c8a96a&label=release" alt="최신 버전" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-111923?style=flat-square&logo=windows11&logoColor=f4ecdc" alt="Windows x64" />
  <img src="https://img.shields.io/badge/macOS%2014%2B-Apple%20silicon-111923?style=flat-square&logo=apple&logoColor=f4ecdc" alt="Apple Silicon 탑재 Mac, macOS 14 이상" />
  <img src="https://img.shields.io/badge/UI-zh--CN%20%7C%20en--US%20%7C%20zh--TW%20%7C%20ko--KR%20%7C%20zh--MY-c29c6d?style=flat-square" alt="중국어 간체, 영어, 중국어 번체, 한국어, 중국어 간체(말레이시아) 지원" />
  <a href="#star-추이"><img src="https://img.shields.io/github/stars/valkia/aramgg_client?style=flat-square&logo=github&color=c8a96a&label=Stars" alt="GitHub Star 수와 추이 보기" /></a>
</p>

<p align="center">
  리그 오브 레전드용 데스크톱 도우미입니다. 챔피언 선택 화면에서 후보를 비교하고, 게임 중에는 증강 승률과 아이템 빌드를 확인하고, 게임이 끝나면 내 선택을 돌아볼 수 있습니다.
</p>

<p align="center">
  <a href="https://github.com/valkia/aramgg_client/releases/latest"><strong>Windows / Mac 다운로드</strong></a>
  ·
  <a href="https://aramgg.com/ko">챔피언 티어 리스트</a>
  ·
  <a href="https://aramgg.com/ko/api"><strong>ARAMGG 데이터 API</strong></a>
  ·
  <a href="https://data.dtodo.cn/developer.html?locale=ko">API 키 발급</a>
  ·
  <a href="#프로젝트-후원">❤️ 프로젝트 후원</a>
</p>

챔피언 순위, 증강 통계, 아이템 빌드는 **ARAMGG Data API**에서 제공합니다. 통계를 조회하거나 내 컴퓨터에서 증강을 인식할 때는 **API 키가 필요 없습니다**. 양 팀의 조합과 현재 아이템에 맞는 추천을 받으려면 **실시간 게임 분석**을 켜세요.

<p align="center">
  <img src="./docs/aramgg-in-game-preview.png" width="100%" alt="증강 카드 세 장 위에 각각 통계가 표시되고 오른쪽에는 현재 챔피언의 추천 증강과 아이템 빌드가 표시된 화면" />
  <br />
  <sub>이전 버전의 중국어 간체 화면입니다. 현재는 증강이 3개 또는 4개일 때 모두 게임 화면과 같은 순서로 통계를 표시합니다.</sub>
</p>

## 설치 및 사용 방법

[공식 다운로드 페이지](https://aramgg.com/ko/client) 또는 [GitHub 최신 릴리스](https://github.com/valkia/aramgg_client/releases/latest)의 **Assets**에서 운영체제에 맞는 파일을 받으세요.

| 운영체제 | 다운로드 파일 | 처음 실행할 때 |
| --- | --- | --- |
| Windows x64 | `aramgg_client.Setup.*.exe` | 설치 파일을 실행한 뒤 ARAMGG와 리그 오브 레전드 클라이언트를 실행하세요. |
| macOS 14 이상 (Apple Silicon) | `ARAMGG-Mac-*-arm64.zip` | 압축을 풀고 앱을 응용 프로그램 폴더로 옮기세요. 화면 기록 권한을 허용한 뒤 앱을 다시 실행하고 게임을 테두리 없음 또는 창 모드로 설정하세요. |

**ironieser** 님이 개발한 Mac 버전은 임시 서명된 앱으로, 아직 Apple 공증을 받지 않았습니다. Tab 키를 누르고 있는 동안 공략을 보려면 입력 모니터링 권한도 필요합니다. [Mac 설치 및 권한 설정 안내](./docs/MACOS.ko.md)를 참고하세요.

한국어로 바꾸려면 홈 화면의 톱니바퀴를 누른 뒤 설정 화면 상단의 언어 목록에서 **한국어**를 선택하세요. 데이터 준비가 끝나면 화면과 데이터가 함께 한국어로 바뀝니다.

ARAMGG는 실행 중인 리그 클라이언트(LCU)에 자동으로 연결됩니다. 연결에 실패하면 **설정 → 게임 폴더 (고급 설정)** 항목에서 경로를 지정하거나 [LCU 연결 문제 해결 가이드](./docs/LCU_TROUBLESHOOTING.md)를 참고하세요.

- **게임 전**에는 **순위**에서 챔피언 티어, 승률, 픽률, 아이템 빌드를 확인하세요. 기기에 데이터가 있으면 리그 클라이언트를 실행하지 않아도 됩니다.
- **챔피언 선택 중**에는 챔피언 상세 창에서 현재 챔피언과 선택 가능한 후보를 비교하세요. ARAMGG는 추천만 표시하며 챔피언 변경, 선택 확정, 교환 수락은 직접 진행합니다.
- **게임 중**에는 각 카드 위에서 증강 통계를, 오른쪽 패널에서 다른 증강과 아이템 빌드를 확인하세요. Tab 키를 길게 누르면 핵심 아이템과 스킬을 찍는 순서를 볼 수 있습니다.
- **게임 후**에는 **전적**에서 승패, KDA, 선택한 증강, 최종 아이템을 확인하세요. **홈 → 지난 경기 복기**에서는 경기 중 받은 추천과 실제 선택을 비교할 수 있습니다.

**설정**에서 상단 오버레이와 오른쪽 패널을 각각 켜거나 끌 수 있습니다. **현재 챔피언의 아이템 자동 설정**을 켜면 추천 빌드가 게임 내 상점의 아이템 세트에 저장됩니다.

## 아수라장 연말 결산

리그 클라이언트에 로그인한 뒤 **홈 → 아수라장 결산**을 여세요. **요약**에서 한 해 동안 플레이한 경기 수와 승률, 가장 자주 고른 챔피언을 확인할 수 있습니다. **전적판**으로 바꾸면 한 칸에 한 경기씩 승패가 표시됩니다.

징크스로 32킬을 올린 날에는 어떤 증강과 아이템을 골랐을까요? **최고** 탭에서 그날의 빌드를 다시 보세요. **기록** 탭에는 물음표 핑을 몇 번 찍었는지, 눈덩이를 몇 번 맞혔는지, 부활을 기다리며 얼마나 많은 시간을 보냈는지 나옵니다.

<p align="center">
  <img src="./docs/assets/year-in-review/ko-KR-overview.png" width="32%" alt="연간 요약 화면. 총 353경기, 승률 57.2%, 가장 많이 플레이한 챔피언은 아리" />
  <img src="./docs/assets/year-in-review/ko-KR-highlight.png" width="32%" alt="최고의 한 판. 징크스로 32/7/24를 기록한 경기의 증강과 아이템" />
  <img src="./docs/assets/year-in-review/ko-KR-extras.png" width="32%" alt="별별 기록. 물음표 핑 230회, 눈덩이 적중 2,590회, 부활 대기 시간 20시간 6분" />
  <br />
  <sub>예시 전적으로 만든 화면입니다. 이 기기나 리그 클라이언트에서 조회할 수 있는 완료된 경기만 집계하며 다시하기 경기는 제외합니다.</sub>
</p>

포스터에는 기본적으로 닉네임이 표시되지 않습니다. 원하는 카드를 골라 포스터를 복사하거나 이미지로 저장할 수 있습니다. 공유 문구만 따로 복사할 수도 있습니다.

## Star 추이

<p align="center">
  <a href="https://www.star-history.com/?repos=valkia%2Faramgg_client&type=date&legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&theme=dark&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" />
      <img src="https://api.star-history.com/chart?repos=valkia/aramgg_client&type=date&legend=top-left&sealed_token=4WUaLyfHuhwVpa6CaVWxo9JwrU2ORlLI9dAYuWiPKDmieAkfPBMEhZVkaRE_Uh1S09rcn68ut9p3OTdv9g44qUeyk6rhtzkLF2KZ2_fbpLsIYVIxlwgpXj4aGR84y6dlAebI8UBtjKZlyxHepOvNbgHdzcQZqUinKSJCfAOSVoRjwL1xngr9YyeBPBBN" alt="aramgg_client Star 추이" width="900" />
    </picture>
  </a>
</p>

## 프로젝트 후원

ARAMGG가 유용했다면 GitHub에서 프로젝트에 Star를 남겨 주세요. 위챗페이나 알리페이로 개발과 유지보수를 후원할 수도 있습니다.

<p align="center">
  <img src="./docs/assets/support/wechat.jpg" alt="위챗페이 후원 QR 코드" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/assets/support/alipay.jpg" alt="알리페이 후원 QR 코드" width="220" />
</p>

## 승률과 추천 데이터는 어디에서 오나요?

| 표시되는 정보 | 출처 |
| --- | --- |
| 챔피언 티어, 승률, 픽률, 챔피언별 증강 기본 추천 순위 | 텐센트가 공개한 중국 서버 통계입니다. **순위 → 통계 기준 및 출처**에서 집계 날짜와 지역을 확인할 수 있습니다. |
| 챔피언과 증강 조합별 승률, 개별 아이템 통계, 증강 조합 통계 | ARAMGG가 여러 지역의 클라이언트에서 업로드한 종료 경기 데이터를 집계합니다. |
| 이번 경기의 팀 조합, 아이템, 증강 선택지 | 로컬 LCU와 Live Client Data API로 경기 상태를 읽고 기기에서 PaddleOCR로 카드 제목을 인식합니다. Windows용 텐센트 클라이언트에서는 게임 로그에서도 증강 선택지와 선택 결과를 읽을 수 있습니다. |
| **전적**에 표시되는 내 경기 기록 | 리그 클라이언트가 승인한 읽기 전용 전적 서비스(SGP)로 현재 로그인한 계정의 아수라장 전적을 조회합니다. |

**추천 1위 증강의 승률이 2위보다 낮은 이유는 뭔가요?** 기본 순위와 승률을 계산할 때 쓰는 경기 표본이 다릅니다. 중국 서버 통계에 순위가 있어도 ARAMGG에 해당 챔피언과 증강을 함께 사용한 경기 기록이 충분히 쌓이지 않으면 승률이 표시되지 않습니다.

앱은 내장 데이터나 캐시를 먼저 사용하고 백그라운드에서 업데이트를 내려받아 검증합니다. **설정 → 데이터 버전**에서 현재 버전을 확인하세요. 한국어, 영어, 중국어 간체, 중국어 번체, 중국어 간체(말레이시아)를 지원하며 화면과 데이터의 언어가 함께 바뀝니다. 시스템의 기본 언어가 한국어이면 처음 실행할 때 한국어로 시작합니다. 기존 언어 설정은 유지됩니다.

증강 인식에는 LCU에서 확인한 게임 언어를 사용합니다. 게임 언어를 확인할 수 없으면 앱의 언어 설정을 따릅니다. 내장 [한국어 PP-OCRv5 모델](./resources/paddleocr/rec-ko/README.md)은 카드가 3장일 때도 4장일 때도 각 카드의 원래 위치에서 제목을 읽습니다.

**전적 업로드**는 개인 API 키와 별개입니다. 서버에서 수집 기능을 켜면 공식 Windows 버전은 수집 조건에 맞는 종료 경기의 기록을 ARAMGG로 전송합니다. 참가자의 PUUID와 Riot ID가 포함될 수 있습니다. [전적 업로드 항목과 범위](./docs/MATCH_HISTORY_UPLOAD_API.md)를 참고하세요.

### 실시간 게임 분석 (선택 사항)

[개발자 콘솔](https://data.dtodo.cn/developer.html?locale=ko)에서 개인 API 키를 발급받아 **홈 → 실시간 게임 분석**에 입력하고 저장하세요. 챔피언이 사망하거나 새로운 증강 선택지가 나오면 앱이 자동으로 분석을 요청해 증강과 다음 구매 아이템을 추천합니다. 분석에 성공할 때마다 **3크레딧**을 사용합니다. [API 페이지](https://aramgg.com/ko/api)에서 사용 한도를 확인하세요.

분석 요청에는 챔피언, 아이템, 증강 ID와 보유 골드, 경기 시간, 양 팀의 킬 수 차이 등의 정보가 포함됩니다. 플레이어 이름, PUUID, 경기 ID는 전송하지 않습니다.

## 내 프로젝트에서 ARAMGG 데이터 사용하기

[ARAMGG 데이터 API](https://aramgg.com/ko/api)는 챔피언, 증강, 아이템 빌드를 조회할 수 있는 REST API와 읽기 전용 MCP 서버를 제공합니다. 다음 명령으로 API 키나 크레딧 없이 [공개 설정](https://data.dtodo.cn/api/v1/ko/config.json)을 확인할 수 있습니다.

```bash
curl -fsSL 'https://data.dtodo.cn/api/v1/ko/config.json'
```

응답의 `dataVersion`을 보고 캐시를 갱신할지 결정하세요. 챔피언 상세 정보처럼 인증이 필요한 API를 호출하기 전에 [개인 키를 발급](https://data.dtodo.cn/developer.html?locale=ko)받고 [API 문서와 필드 설명](https://data.dtodo.cn/api/v1/ko/docs/cf-data-api.md)을 확인하세요.

## 라이선스 및 기여

관리자가 라이선스를 부여할 권한이 있는 클라이언트 원본 코드는 [MPL-2.0](./LICENSE)에 따라 상업적으로도 사용할 수 있습니다. **기존 PR 4건의 외부 기여분은 허가가 확인되지 않아 이번 라이선스 적용 대상에서 제외됩니다.** 재배포 전에 [적용 범위, 예외 및 해당 소스 코드](./LICENSING.md)를 확인하세요.

[기여 안내](./CONTRIBUTING.md) · [제3자 고지](./THIRD_PARTY_NOTICES.md) · [브랜드 사용](./TRADEMARK.md) · [API 이용 약관](./API_TERMS.md)

## 개발 및 기술 문서

- [로컬 개발, 빌드 및 테스트 (영어)](./README.en.md#develop-locally) · [기술 문서 및 릴리스 절차 (영어)](./README.en.md#documentation)
- [피드백 및 로그](./docs/FEEDBACK.md) · [성능 및 발열 문제 해결](./docs/PERFORMANCE_DIAGNOSTICS.md) · [LCU 연결 문제 해결](./docs/LCU_TROUBLESHOOTING.md)
