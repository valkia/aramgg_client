import type { ChampionPatchEvidence } from './patch-evidence.ts'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorKeyStatus,
  LiveAdvisorKeyStatusResult,
  LiveAdvisorRecap,
  LiveAdvisorRecapHistory,
  RecapLimit,
  LiveAdvisorSessionUpdate,
  LiveAdvisorSnapshotResult,
} from './live-advisor-types.ts'

export type Unsubscribe = () => void
export const QUICK_GUIDE_HEADER_HEIGHT = 44

export type AppStoreKey =
  | 'lastSelectedChampionId'
  | 'itemSets.autoApplyAram'
  | 'championInsight.showDetails'
  | 'championInsight.hideOnGameStart'
  | 'championInsight.alwaysOnTop'
  | 'championInsight.tabGuide'
  | 'liveAdvisor.showQuickAdvice'
  | 'liveAdvisor.autoRequests'
  | 'augments.showTopOverlay'
  | 'augments.showSidePanel'
  | 'postGameShare.autoShow'

export type SupportedDataLocale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ko-KR' | 'zh-MY'

export interface ChampionRankingEntry {
  championId: number
  name: string
  searchAliases?: string[]
  roles?: string[]
  alias: string
  title: string
  iconUrl: string | null
  tier: number | null
  winRate: number | null
  pickRate: number | null
  numGames: number | null
  gamePatch: string
  statsDate: string
  source: string
  region: string
}

export interface ChampionRankings {
  locale: SupportedDataLocale
  dataVersion: string
  gamePatch: string
  generatedAt: string
  champions: ChampionRankingEntry[]
}

export interface ChampionRankingsResult extends OperationResult {
  data?: ChampionRankings
}

export type FeedbackCategory = 'suggestion' | 'question' | 'bug' | 'other'

export interface FeedbackSubmissionPayload {
  category: FeedbackCategory
  message: string
  contact?: string
  locale: SupportedDataLocale
  image?: Uint8Array
}

export interface FeedbackSubmissionResult extends OperationResult {
  id?: string
  logsIncluded?: number
}

export type GameflowPhase =
  | 'None'
  | 'Lobby'
  | 'Matchmaking'
  | 'CheckedIntoGame'
  | 'ReadyCheck'
  | 'ChampSelect'
  | 'GameStart'
  | 'InProgress'
  | 'WaitingForStats'
  | 'PreEndOfGame'
  | 'EndOfGame'

export type ChampSelectSnapshotStatus =
  | 'unavailable'
  | 'not-in-champ-select'
  | 'empty'
  | 'ready'

export interface LooseRecord {
  [key: string]: unknown
}

export interface OperationResult extends LooseRecord {
  success: boolean
  error?: string
}

/** A locally collected champion + augment/item outcome aggregate. */
export interface LocalMatchHistoryStat extends LooseRecord {
  championId: number
  championName?: string
  subjectId: number
  subjectName?: string
  samples: number
  wins: number
  winRate: number
}

export interface LocalMatchHistoryRecentMatch extends LooseRecord {
  gameId: number
  gameCreation: number
  gameMode: string
  queueId: number
  championId: number
  championName?: string
  kills: number
  deaths: number
  assists: number
  win: boolean
  subteamPlacement: number | null
}

export interface LocalMatchHistoryOverview extends LooseRecord {
  /** LCU platform/shard, e.g. HN10, NA1, KR. Statistics never mix platforms. */
  platformId: string | null
  gameCount: number
  playerCount: number
  hextechAramGameCount: number
  availableMatchedPlayerCount: number
  pendingUploadCount: number
}

export interface LocalMatchHistorySummary extends LooseRecord {
  updatedAt: number
  currentPlayer: {
    name: string
  } | null
  overview: LocalMatchHistoryOverview
  recentMatches: LocalMatchHistoryRecentMatch[]
  augmentStats: LocalMatchHistoryStat[]
  itemStats: LocalMatchHistoryStat[]
}

export interface LocalMatchHistorySummaryResult extends OperationResult {
  data: LocalMatchHistorySummary
}

export interface HextechAramMatchHistoryAsset extends LooseRecord {
  id: number
  name?: string
  iconUrl?: string
  description?: string
  rarity?: string
}

export type HextechAramMatchResult = 'win' | 'loss' | 'remake'

export interface HextechAramMatchParticipant {
  participantId: number
  playerKey?: string
  teamId: number
  playerName: string
  isCurrentPlayer: boolean
  championId: number
  championName?: string
  championIconUrl?: string
  result: HextechAramMatchResult
  kills: number
  deaths: number
  assists: number
  // Query-only raw values; display K/D/A may already have missing values normalized to zero.
  participationStats?: { kills: number | null; assists: number | null }
  damageToChampions: number | null
  damageTaken: number | null
  totalHeal: number | null
  damageToTurrets: number | null
  goldEarned: number | null
  minionsKilled: number | null
  spell1Id: number | null
  spell2Id: number | null
  tripleKills: number | null
  quadraKills: number | null
  pentaKills: number | null
  items: HextechAramMatchHistoryAsset[]
  augments: HextechAramMatchHistoryAsset[]
}

export interface HextechAramMatchHistoryMatch extends LooseRecord {
  gameId: number
  gameCreation: number
  gameDuration: number
  gameVersion: string
  championId: number
  championName?: string
  championIconUrl?: string
  kills: number
  deaths: number
  assists: number
  result: HextechAramMatchResult
  augments: HextechAramMatchHistoryAsset[]
  items: HextechAramMatchHistoryAsset[]
  participants?: HextechAramMatchParticipant[]
}

export interface HextechAramMatchHistoryPage extends LooseRecord {
  /** Ephemeral main-process selection capability; absent outside a live main-window query. */
  snapshotId?: string
  locale?: SupportedDataLocale
  playerName: string
  platformId: string
  queriedAt: number
  startIndex: number
  count: number
  returnedCount: number
  hasPrevious: boolean
  hasMore: boolean
  matches: HextechAramMatchHistoryMatch[]
}

export interface HextechAramMatchHistoryQuery extends LooseRecord {
  startIndex?: number
  count?: number
}

export interface HextechAramMatchHistoryQueryResult extends OperationResult {
  data?: HextechAramMatchHistoryPage
  errorCode?: 'login-required' | 'snapshot-invalid'
}

export interface ReviewChampion {
  id: number
  name?: string
  alias?: string
}

export interface ReviewAsset {
  id: number
  name?: string
  image?: string
}

export const TEEMO_ID = 17
export const REVIEW_COUNTER_KEYS = [
  'enemyMissingPings', 'snowballsHit', 'totalTimeSpentDead', 'skillshotsDodged', 'teemoKills', 'teemoRCasts',
] as const
export type ReviewCounterKey = typeof REVIEW_COUNTER_KEYS[number]

export interface YearInReviewStats {
  firstAt: number
  lastAt: number
  games: number
  wins: number
  /** One win flag per counted game, oldest first. */
  outcomes: boolean[]
  seconds: number
  months: number[]
  champions: number
  heartsteelGames: number
  lateGames: number
  kills: number
  assists: number
  /** games includes recorded zeros. Teemo rows are scoped to matches against or as Teemo. */
  funStats: { key: ReviewCounterKey; total: number; max: number; games: number; eligibleGames: number }[]
  uniqueAugments: number
  augmentProgress: { tried: number; total: number } | null
  favoriteChampion: ReviewChampion & { games: number; wins: number }
  favoriteAugment: { id: number; name?: string; games: number; wins: number } | null
  lateMatch: {
    playedAt: number
    mine: ReviewChampion
    ally: { name: string; champion: ReviewChampion } | null
  } | null
  busiestDay: {
    /** Local 05:00 boundary, even if all games started after midnight. */
    dayStart: number
    startedAt: number
    endedAt: number | null
    results: boolean[]
    champion: ReviewChampion
  } | null
  partner: {
    name: string
    games: number
    wins: number
    mine: ReviewChampion
    theirs: ReviewChampion
  } | null
  highlight: {
    stat: 'kills' | 'assists'
    playedAt: number
    championId: number
    championName?: string
    alias?: string
    win: boolean
    augments: ReviewAsset[]
    items: ReviewAsset[]
    kills: number
    deaths: number
    assists: number
  }
}

export interface YearInReview {
  year: number
  locale: SupportedDataLocale
  playerName: string
  partial: 'unavailable' | 'limit' | null
  stats: YearInReviewStats | null
}

export interface YearInReviewResult extends OperationResult {
  data?: YearInReview
}

export interface MatchDetailSelection {
  snapshotId: string
  gameId: number
}

export interface MatchDetailSnapshot {
  match: HextechAramMatchHistoryMatch
  playerName: string
  platformId: string
  locale: SupportedDataLocale
  queriedAt: number
}

export interface MatchDetailSnapshotResult extends OperationResult {
  data?: MatchDetailSnapshot
}

export interface ClientVersionInfo extends LooseRecord {
  currentVersion?: string
  latestVersion?: string
  dataVersion?: string
  gamePatch?: string
  locale?: SupportedDataLocale
  downloadUrl?: string
  isNewer?: boolean
  severity?: string
  statusText?: string
  changelog?: LooseRecord[]
}

export interface AppUpdateState extends LooseRecord {
  phase?: string
  latestVersion?: string
  manualDownloadUrl?: string
  /** 当前平台不使用远端更新源（macOS 预览版），renderer 不展示 Windows 下载入口和检查更新。 */
  platformUnsupported?: boolean
  downloadDeferred?: boolean
  canCheck?: boolean
  canInstall?: boolean
  progress?: {
    percent?: number
    bytesPerSecond?: number
    [key: string]: unknown
  }
}

export interface TeamMember extends LooseRecord {
  cellId: number
  championId: number
  summonerId?: number
  spell1Id?: number
  spell2Id?: number
  championPickIntent?: number
}

export interface ChampSelectAction extends LooseRecord {
  actorCellId: number
  championId: number
  type: string
  completed: boolean
  id?: number
}

export interface ChampSelectBenchChampion extends LooseRecord {
  championId: number
  isPriority?: boolean
}

export interface ChampSelectTimer extends LooseRecord {
  adjustedTimeLeftInPhase?: number
  internalNowInEpochMs?: number
  phase?: string
  totalTimeInPhase?: number
}

export interface ChampSelectSession extends LooseRecord {
  localPlayerCellId: number
  myTeam: TeamMember[]
  theirTeam: TeamMember[]
  actions: ChampSelectAction[][]
  benchEnabled?: boolean
  benchChampions?: ChampSelectBenchChampion[]
  timer?: ChampSelectTimer
  errorCode?: string
}

export interface ChampSelectSnapshot extends LooseRecord {
  connected: boolean
  gameflowPhase: GameflowPhase | null
  isInChampSelect: boolean
  champSelectSession: ChampSelectSession | null
  localPlayerCellId: number | null
  selfChampionId: number | null
  /** Local offered cards, only while the player has not selected a champion. */
  subsetChampionIds: number[]
  benchEnabled: boolean
  benchChampions: ChampSelectBenchChampion[]
  myTeam: TeamMember[]
  actions: ChampSelectAction[][]
  timer: ChampSelectTimer | null
  status: ChampSelectSnapshotStatus
  reason: string | null
  updatedAt: number
}

export interface PerkPage extends LooseRecord {
  id: number
  name: string
  current: boolean
  isDeletable: boolean
  selectedPerkIds: number[]
  primaryStyleId: number
  subStyleId: number
}

export type AramRoleFit = 'tank' | 'marksman' | 'mage'

export interface AramRecommendationCandidate extends LooseRecord {
  championId: number
  name: string
  source: 'current' | 'subset' | 'bench' | 'teammate'
  sourceLabel: string
  isCurrent: boolean
  winRate: number | null
  pickRate: number | null
  games: number | null
  tier: number | null
  dataAvailable: boolean
  roleFit?: AramRoleFit
  score: number
  /** Weighted field availability, not a statistical confidence or win probability. */
  confidence: number
  reasons: string[]
}

export type AramRecommendationDecisionReason =
  | 'no-candidates'
  | 'no-current-champion'
  | 'no-alternatives'
  | 'current-best'
  | 'small-difference'
  | 'teammate-higher'
  | 'bench-higher'
  | 'subset-higher'
  | 'subset-pick'

export interface AramBenchRecommendation extends LooseRecord {
  readOnly: true
  status: string
  reason: string | null
  decisionReason: AramRecommendationDecisionReason | null
  gameflowPhase: GameflowPhase | null
  currentChampion: AramRecommendationCandidate | null
  recommendedChampion: AramRecommendationCandidate | null
  candidates: AramRecommendationCandidate[]
  deltaScore: number
  confidence: number
  reasons: string[]
  generatedAt: number
}

export interface LcuStatusResult extends OperationResult {
  active: boolean
}

export interface LcuSessionResult extends OperationResult {
  session: ChampSelectSession | null
}

export interface LcuSnapshotResult extends OperationResult {
  snapshot: ChampSelectSnapshot | null
}

export interface LcuRecommendationResult extends OperationResult {
  recommendation: AramBenchRecommendation
}

export interface LcuPerkListResult extends OperationResult {
  perks: PerkPage[]
}

export interface LcuChampionIdResult extends OperationResult {
  championId: number | null
}

export interface LcuGameflowResult extends OperationResult {
  phase: GameflowPhase | null
}

export interface LocaleInfo extends LooseRecord {
  locale: SupportedDataLocale
  dataVersion?: string
  supportedLocales: ReadonlyArray<{
    code: SupportedDataLocale
    label: string
    nativeLabel: string
  }>
}

/** 按住 Tab 局内速查状态；supported 仅在 macOS 原生监听可用时为 true。 */
export interface TabGuideStatus {
  supported: boolean
  enabled: boolean
  authorized: boolean
}

export interface OverlayPayload extends LooseRecord {
  presentation?: 'in-game' | 'quick-guide' | 'tab-guide' | 'full'
  championId?: number | null
  championName?: string
  augments?: LooseRecord[]
  dataSource?: string
  timestamp?: number
  error?: string
}

export interface GamePhaseChangedPayload {
  phase: GameflowPhase | null
  prevPhase: GameflowPhase | null
}

export interface LcuConnectionState {
  connection: 'checking' | 'connected' | 'disconnected' | 'unavailable' | 'liveOnly'
  phase: GameflowPhase | null
  revision: number
}

export interface ChampionMonitorState {
  phase: GameflowPhase | null
  selectedChampionId: number | null
  lastChampionId: number | null
  revision: number
}

export interface LocaleChangedPayload extends LooseRecord {
  locale: SupportedDataLocale
  dataVersion?: string
}

export interface MatchHistoryUpdatedPayload {
  updatedAt: number
}

export interface ElectronEventMap {
  fromMain: [payload?: unknown]
  'for-popup': [payload: OverlayPayload]
  'screenshot-taken': [payload: LooseRecord]
  'winrate-updated': [payload: LooseRecord]
  'auto-screenshot-taken': [payload: LooseRecord]
  'game-phase-changed': [payload: GamePhaseChangedPayload]
  'lcu-connection-changed': [payload: LcuConnectionState]
  'champion-monitor-changed': [payload: ChampionMonitorState]
  'champ-select-start': [payload?: LooseRecord]
  'item-set-auto-apply-completed': [payload: LooseRecord]
  'game-started': [payload?: LooseRecord]
  'game-in-progress': [payload?: LooseRecord]
  'bench-recommendation-preview': [payload: AramBenchRecommendation]
  'augment-detection-started': [payload?: LooseRecord]
  'augment-detected': [payload: OverlayPayload]
  'augment-cleared': [payload?: LooseRecord]
  'game-ended': [payload?: LooseRecord]
  'end-of-game': [payload?: LooseRecord]
  'post-game-share-ready': [payload: LooseRecord]
  'quit-confirm-requested': []
  'app-update-status-changed': [payload: AppUpdateState]
  'locale-changed': [payload: LocaleChangedPayload]
  'match-history-updated': [payload: MatchHistoryUpdatedPayload]
  'match-history-review-preview': [requestId: number, review: YearInReview]
  'live-advisor-key-status-changed': [payload: LiveAdvisorKeyStatus]
  'live-advisor-session-changed': [payload: LiveAdvisorSessionUpdate]
  'live-advisor-recap-ready': [payload: LiveAdvisorRecap | null]
}

export type ElectronEventChannel = keyof ElectronEventMap

export interface ElectronAPI {
  store: {
    get<T = unknown>(key: AppStoreKey): Promise<T | undefined>
    set<T = unknown>(key: AppStoreKey, value: T): Promise<void>
    delete(key: AppStoreKey): Promise<void>
  }
  windows: {
    ready(): void
    showPopup(data: OverlayPayload): void
    showCurrentChampion(presentation?: 'quick'): Promise<OperationResult>
    setQuickGuideDragging(active: boolean): void
    getTabGuideStatus(): Promise<TabGuideStatus>
    setTabGuideEnabled(enabled: boolean): Promise<TabGuideStatus>
    hidePopup(reason?: string): void
    hideFloating(reason?: string): void
    hideAugmentSidePanel(reason?: string): void
    toggleMain(): void
    confirmQuit(): Promise<OperationResult>
    restart(): void
  }
  appInfo: {
    getVersionInfo(): Promise<OperationResult & { data?: ClientVersionInfo }>
    openLogDirectory(): Promise<OperationResult>
  }
  appUpdate: {
    getState(): Promise<OperationResult & { data?: AppUpdateState }>
    check(): Promise<OperationResult & { data?: AppUpdateState }>
    download(): Promise<OperationResult & { data?: AppUpdateState }>
    install(): Promise<OperationResult & { data?: AppUpdateState }>
  }
  analytics: {
    getStatus(): Promise<LooseRecord>
    setEnabled(enabled: boolean): Promise<LooseRecord>
    track(name: string, properties?: LooseRecord): Promise<LooseRecord>
  }
  locale: {
    get(): Promise<LocaleInfo>
    set(locale: SupportedDataLocale): Promise<LocaleInfo>
  }
  screenshot: {
    capture(): Promise<LooseRecord>
    analyze(imagePathOrBuffer: string | Uint8Array): Promise<LooseRecord>
  }
  winrate: {
    get(data: LooseRecord): Promise<OperationResult & { augments?: LooseRecord[]; timing?: LooseRecord }>
    loadChampionData(championId: number): Promise<OperationResult & { locale?: SupportedDataLocale; dataVersion?: string; data?: LooseRecord & { patchEvidence?: ChampionPatchEvidence | null } }>
  }
  champions: {
    getRankings(): Promise<ChampionRankingsResult>
    openDetail(championId: number): Promise<OperationResult>
  }
  autoScreenshot: {
    start(config?: LooseRecord): Promise<LooseRecord>
    stop(): Promise<LooseRecord>
    setConfig(config: LooseRecord): Promise<LooseRecord>
    getStats(): Promise<LooseRecord>
    getConfig(): Promise<LooseRecord>
  }
  itemSets: {
    getAramStatus(): Promise<OperationResult>
    installAramChampion(payload: LooseRecord): Promise<OperationResult>
  }
  matchHistory: {
    getLocalSummary(): Promise<LocalMatchHistorySummaryResult>
    queryCurrent(payload?: HextechAramMatchHistoryQuery): Promise<HextechAramMatchHistoryQueryResult>
    yearInReview(year: number, onPreview?: (review: YearInReview) => void): Promise<YearInReviewResult>
    cancelYearInReview(): Promise<void>
    openDetail(selection: MatchDetailSelection): Promise<OperationResult>
    getDetailSnapshot(): Promise<MatchDetailSnapshotResult>
  }
  feedback: {
    submit(payload: FeedbackSubmissionPayload): Promise<FeedbackSubmissionResult>
  }
  lcu: {
    getConnectionState(): Promise<LcuConnectionState>
    getChampionMonitorState(): Promise<ChampionMonitorState>
    getChampionId(): Promise<LcuChampionIdResult>
    getStatus(): Promise<LcuStatusResult>
    getCurrentSession(): Promise<LcuSessionResult>
    getChampSelectSnapshot(): Promise<LcuSnapshotResult>
    getAramBenchRecommendation(): Promise<LcuRecommendationResult>
    getPerkList(): Promise<LcuPerkListResult>
    applyPerk(data: LooseRecord): Promise<OperationResult>
    getGameflowPhase(): Promise<LcuGameflowResult>
    getManualLeaguePath(): Promise<LooseRecord>
    selectManualLeaguePath(): Promise<LooseRecord>
    validateManualLeaguePath(lolPath: string): Promise<LooseRecord>
    setManualLeaguePath(lolPath: string): Promise<LooseRecord>
    clearManualLeaguePath(): Promise<LooseRecord>
  }
  diagnostics: {
    testShowFloating(data: LooseRecord): Promise<OperationResult>
    testShowRandomFloating(): Promise<OperationResult>
    testShowRandomPopup(): Promise<OperationResult>
    testShowQuickGuide(): Promise<OperationResult>
    testShowBenchRecommendation(): Promise<OperationResult>
    logRendererError(errorData: LooseRecord): Promise<OperationResult>
    logRendererInfo(data: LooseRecord): void
    testDatabaseLoad(): Promise<OperationResult>
  }
  shell: {
    openExternal(url: string): Promise<OperationResult>
  }
  postGameShare: {
    getLatest(): Promise<OperationResult & { data?: LooseRecord }>
    refresh(): Promise<OperationResult & { data?: LooseRecord }>
    createMock(): Promise<OperationResult & { data?: LooseRecord }>
    copyImage(dataUrl: string): Promise<OperationResult>
    saveImage(dataUrl: string, suggestedFilename?: string): Promise<OperationResult>
  }
  liveAdvisor: {
    getKeyStatus(): Promise<LiveAdvisorKeyStatusResult>
    setApiKey(apiKey: string): Promise<LiveAdvisorKeyStatusResult>
    clearApiKey(): Promise<LiveAdvisorKeyStatusResult>
    getMatchSnapshot(options?: { fallbackChampionId?: number | null }): Promise<LiveAdvisorSnapshotResult>
    getSession(): Promise<LiveAdvisorSessionUpdate>
    refreshQuota(): Promise<OperationResult>
    getRecap(): Promise<LiveAdvisorRecap | null>
    getRecapHistory(): Promise<LiveAdvisorRecapHistory>
    setRecapLimit(limit: RecapLimit, expected: number[]): Promise<OperationResult>
    clearRecaps(expected: number[]): Promise<OperationResult>
    deleteRecap(endedAt: number): Promise<OperationResult>
    analyze(options?: LiveAdvisorAnalyzeOptions): Promise<LiveAdvisorAnalyzeResult>
    reportDisplay(id: string, status: 'visible' | 'closed'): Promise<void>
  }
  events: {
    on<K extends ElectronEventChannel>(
      channel: K,
      callback: (...args: ElectronEventMap[K]) => void,
    ): Unsubscribe
    once<K extends ElectronEventChannel>(
      channel: K,
      callback: (...args: ElectronEventMap[K]) => void,
    ): Unsubscribe
  }
}
