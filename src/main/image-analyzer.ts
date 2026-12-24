// @ts-nocheck
/**
 * 图像分析模块 - 检测游戏内海克斯选择界面和识别英雄
 *
 * 【重要说明 - 2026-01-31】
 * 原计划使用颜色特征检测海克斯卡片，但该方案存在以下问题：
 * 1. 误检率高 - 游戏UI中其他元素也包含类似的颜色组合
 * 2. 检测不稳定 - 不同分辨率、光照条件下颜色阈值难以统一
 * 3. 维护成本高 - 需要针对每种截图情况调整复杂的颜色阈值
 *
 * 当前方案：OCR识别海克斯名称
 * - 直接OCR识别屏幕中央区域的文本
 * - 匹配海克斯数据库中的名称
 * - 更可靠、更简单、更易维护
 *
 * OCR 由 Node 端 PaddleOCR ONNX 后端处理。
 */

import sharp from 'sharp'
import https from 'https'
import axios from 'axios'
import path from 'path'
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import {
    DEFAULT_DATA_LOCALE,
    SUPPORTED_DATA_LOCALES,
    getDataLocale,
    loadAugmentBaseForOcrLocale,
    tryNormalizeDataLocale,
} from './data-loader.ts'
import logger from './modules/logger.ts'
import { ensureOnnxruntimeNativeDllPath } from './modules/onnxruntime-native-path.ts'
import { createKoreanTitleRecognizer, createTitleReader } from './paddle-title-ocr.ts'
import { discoverLcuAuthFromProcess } from './services/lcu/process-auth-discovery.ts'
import { detectAugmentCardLayout } from './augment-card-frame.ts'
import { getAugmentCardGeometry, LEGACY_THREE_CARD_LAYOUT } from './augment-card-layout.ts'

sharp.concurrency(Number(process.env.ARAMGG_SHARP_CONCURRENCY) || 2)

// ES Module 中获取 __dirname
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// 海克斯卡片的颜色特征（使用 HSV 颜色空间进行更精确的检测）
// 关键洞察：卡片的边框是亮白色，内部才是稀有度颜色
const AUGMENT_COLORS = {
    // 最重要：白色/明亮的卡片边框
    white: {
        // 白色/明亮色：宽松范围（能检测demo和真实截图）
        h: [0, 360], s: [0, 50], v: [220, 255],
        rgbFallback: { r: [200, 255], g: [200, 255], b: [200, 255] },
        name: '白色边框',
        minPixels: 100,
    },
    gold: {
        // 金色
        h: [20, 45], s: [100, 255], v: [180, 255],
        rgbFallback: { r: [200, 255], g: [160, 200], b: [0, 80] },
        name: '金色',
        minPixels: 50,
    },
    purple: {
        // 紫色
        h: [270, 330], s: [80, 255], v: [120, 255],
        rgbFallback: { r: [160, 220], g: [60, 140], b: [180, 255] },
        name: '紫色',
        minPixels: 50,
    },
    blue: {
        // 蓝色
        h: [200, 240], s: [80, 255], v: [120, 255],
        rgbFallback: { r: [60, 150], g: [120, 200], b: [200, 255] },
        name: '蓝色',
        minPixels: 50,
    },
}

// 加载完整的海克斯数据库
let AUGMENT_DATABASE = null
const loadedAugmentLocales = new Set()
const augmentLocaleLoadPromises = new Map()
const augmentLocaleRetryAfter = new Map()
let cachedGameOcrLocaleHint = null
let gameOcrLocaleHintExpiresAt = 0
let gameOcrLocaleHintPromise = null

const GAME_OCR_LOCALE_HINT_TTL_MS = 60 * 1000
const GAME_OCR_LOCALE_HINT_FAILURE_TTL_MS = 2 * 60 * 1000
const AUGMENT_LOCALE_RETRY_DELAY_MS = 30 * 1000
const RIOT_CLIENT_REGION_LOCALE_ENDPOINT = '/riotclient/region-locale'
const riotClientLocaleHttpsAgent = new https.Agent({ rejectUnauthorized: false })
const AUGMENT_RARITY_MAP = {
    'kSilver': 'silver',
    'kGold': 'gold',
    'kPrismatic': 'prismatic',
}

function getSupportedOcrLocales() {
    const locales = SUPPORTED_DATA_LOCALES.map(locale => locale.code)
    return [DEFAULT_DATA_LOCALE, ...locales.filter(locale => locale !== DEFAULT_DATA_LOCALE)]
}

function extractRiotLocaleHintDetail(payload) {
    if (!payload || typeof payload !== 'object') {
        return {
            locale: tryNormalizeDataLocale(payload),
            sourceKey: 'value',
            rawValue: String(payload || '').slice(0, 80),
        }
    }

    for (const key of ['locale', 'webLanguage', 'language', 'gameLocale']) {
        const locale = tryNormalizeDataLocale(payload[key])
        if (locale) {
            return {
                locale,
                sourceKey: key,
                rawValue: String(payload[key] || '').slice(0, 80),
            }
        }
    }

    return {
        locale: null,
        sourceKey: null,
        rawValue: null,
    }
}

function summarizeRiotLocalePayload(payload) {
    if (!payload || typeof payload !== 'object') {
        return {
            type: typeof payload,
            value: String(payload || '').slice(0, 80),
        }
    }

    return {
        type: Array.isArray(payload) ? 'array' : 'object',
        keys: Object.keys(payload).slice(0, 20),
        locale: payload.locale || null,
        webLanguage: payload.webLanguage || null,
        language: payload.language || null,
        gameLocale: payload.gameLocale || null,
    }
}

async function resolveGameOcrLocaleHint(refreshWithinMs = 0) {
    const configuredLocale = tryNormalizeDataLocale(process.env.ARAMGG_OCR_LOCALE)
    if (configuredLocale) {
        logger.debug('[augment-ocr] using configured OCR locale hint', {
            locale: configuredLocale,
        })
        return configuredLocale
    }

    const now = Date.now()
    if (now + refreshWithinMs < gameOcrLocaleHintExpiresAt) {
        logger.debug('[augment-ocr] Riot client locale hint cache hit', {
            locale: cachedGameOcrLocaleHint,
            ttlMs: gameOcrLocaleHintExpiresAt - now,
        })
        return cachedGameOcrLocaleHint
    }

    if (gameOcrLocaleHintPromise) {
        logger.debug('[augment-ocr] Riot client locale hint request joined')
        return gameOcrLocaleHintPromise
    }

    gameOcrLocaleHintPromise = (async () => {
        try {
            const [token, port] = await discoverLcuAuthFromProcess()
            let locale = null
            let endpointStatus = null
            let localeDetail = {
                locale: null,
                sourceKey: null,
                rawValue: null,
            }
            let payloadSummary = null

            logger.debug('[augment-ocr] Riot client locale auth discovery', {
                found: !!(token && port),
                port: port || null,
            })

            if (token && port) {
                const result = await axios.get(`https://127.0.0.1:${port}${RIOT_CLIENT_REGION_LOCALE_ENDPOINT}`, {
                    auth: {
                        username: 'riot',
                        password: token,
                    },
                    httpsAgent: riotClientLocaleHttpsAgent,
                    validateStatus: status => status < 500,
                    timeout: 1200,
                })
                endpointStatus = result?.status || null
                payloadSummary = summarizeRiotLocalePayload(result?.data)
                localeDetail = endpointStatus && endpointStatus < 400
                    ? extractRiotLocaleHintDetail(result.data)
                    : localeDetail
                locale = localeDetail.locale
            }

            cachedGameOcrLocaleHint = locale
            gameOcrLocaleHintExpiresAt = Date.now() + (locale
                ? GAME_OCR_LOCALE_HINT_TTL_MS
                : GAME_OCR_LOCALE_HINT_FAILURE_TTL_MS)

            logger.info('[augment-ocr] Riot client locale hint probe completed', {
                locale,
                sourceKey: localeDetail.sourceKey,
                rawValue: localeDetail.rawValue,
                endpoint: token && port ? RIOT_CLIENT_REGION_LOCALE_ENDPOINT : null,
                status: endpointStatus,
                port: port || null,
                hasAuth: !!(token && port),
                payload: payloadSummary,
                cacheTtlMs: locale ? GAME_OCR_LOCALE_HINT_TTL_MS : GAME_OCR_LOCALE_HINT_FAILURE_TTL_MS,
            })

            return locale
        } catch (error) {
            cachedGameOcrLocaleHint = null
            gameOcrLocaleHintExpiresAt = Date.now() + GAME_OCR_LOCALE_HINT_FAILURE_TTL_MS
            logger.debug('[augment-ocr] Riot client locale hint unavailable:', error.message)
            return null
        } finally {
            gameOcrLocaleHintPromise = null
        }
    })()

    return gameOcrLocaleHintPromise
}

function buildOcrLocalePriority(localeHint) {
    const locales = getSupportedOcrLocales()
    const ordered = []

    if (localeHint && locales.includes(localeHint)) {
        ordered.push(localeHint)
    }

    for (const locale of locales) {
        if (!ordered.includes(locale)) {
            ordered.push(locale)
        }
    }

    return ordered
}

function getLocalePriority(locale, localePriority) {
    const index = localePriority.indexOf(locale)
    return index === -1 ? localePriority.length : index
}

function createAugmentOcrRecord(augment) {
    return {
        id: augment.id,
        name: augment.name,
        rarity: AUGMENT_RARITY_MAP[augment.rarity] || 'unknown',
        iconPath: augment.iconPath,
        localizedNames: {},
        ocrNames: [],
    }
}

function mergeAugmentBaseRecord(database, augment, locale) {
    const id = String(augment?.id || '')
    const name = String(augment?.name || '').trim()
    if (!id || !name) {
        return false
    }

    let record = database[id]
    if (!record) {
        record = createAugmentOcrRecord({
            ...augment,
            id,
            name,
        })
        database[id] = record
    } else if (locale === DEFAULT_DATA_LOCALE) {
        record.name = name
        record.rarity = AUGMENT_RARITY_MAP[augment.rarity] || record.rarity || 'unknown'
        record.iconPath = augment.iconPath || record.iconPath
    } else {
        record.name = record.name || name
        record.rarity = record.rarity || AUGMENT_RARITY_MAP[augment.rarity] || 'unknown'
        record.iconPath = record.iconPath || augment.iconPath
    }

    const normalizedName = normalizeOcrText(name)
    if (!normalizedName) {
        return false
    }

    record.localizedNames[locale] = name
    if (!record.ocrNames.some(entry => entry.normalizedName === normalizedName
        && (entry.locale === 'ko-KR') === (locale === 'ko-KR'))) {
        record.ocrNames.push({
            locale,
            name,
            normalizedName,
        })
    }

    return true
}

async function loadAugmentOcrLocale(locale) {
    if (loadedAugmentLocales.has(locale)) {
        return true
    }

    const pending = augmentLocaleLoadPromises.get(locale)
    if (pending) {
        return pending
    }

    const retryAt = augmentLocaleRetryAfter.get(locale) || 0
    if (Date.now() < retryAt) {
        return false
    }

    const request = (async () => {
        try {
            const result = await loadAugmentBaseForOcrLocale(locale)
            if (result.locale !== locale) {
                throw new Error(`requested ${locale}, received ${result.locale}`)
            }

            if (!AUGMENT_DATABASE) {
                AUGMENT_DATABASE = {}
            }

            let invalidCount = 0
            let ocrNameCount = 0
            for (const augment of result.augments) {
                if (mergeAugmentBaseRecord(AUGMENT_DATABASE, augment, locale)) {
                    ocrNameCount++
                } else {
                    invalidCount++
                }
            }

            loadedAugmentLocales.add(locale)
            augmentLocaleRetryAfter.delete(locale)
            AUGMENT_MATCH_ENTRIES = null
            logger.info('[augment-ocr] locale augment names loaded', {
                locale,
                dataVersion: result.dataVersion,
                source: result.source,
                augmentCount: result.augments.length,
                ocrNameCount,
                invalidCount,
            })
            return true
        } catch (error) {
            augmentLocaleRetryAfter.set(locale, Date.now() + AUGMENT_LOCALE_RETRY_DELAY_MS)
            logger.warn('[augment-ocr] locale augment data unavailable; retry scheduled', {
                locale,
                retryDelayMs: AUGMENT_LOCALE_RETRY_DELAY_MS,
                error: error?.message || String(error),
            })
            return false
        }
    })().finally(() => {
        augmentLocaleLoadPromises.delete(locale)
    })

    augmentLocaleLoadPromises.set(locale, request)
    return request
}

/**
 * Loads only the OCR names needed for the current frame. Other supported
 * locales hydrate in the background and failures remain retryable.
 */
async function initAugmentDatabase(preferredLocale = null) {
    if (!AUGMENT_DATABASE) {
        AUGMENT_DATABASE = {}
        AUGMENT_MATCH_ENTRIES = null
    }

    const foregroundLocales = [
        preferredLocale || getDataLocale(),
        DEFAULT_DATA_LOCALE,
    ]
        .filter(locale => getSupportedOcrLocales().includes(locale))
        .filter((locale, index, locales) => locales.indexOf(locale) === index)

    await Promise.all(foregroundLocales.map(locale => loadAugmentOcrLocale(locale)))

    const backgroundLocales = getSupportedOcrLocales().filter(
        locale => !foregroundLocales.includes(locale) && !loadedAugmentLocales.has(locale)
    )
    for (const locale of backgroundLocales) {
        void loadAugmentOcrLocale(locale)
    }

    const totalCount = Object.keys(AUGMENT_DATABASE).length
    logger.debug('[augment-ocr] augment database ready', {
        preferredLocale,
        foregroundLocales,
        loadedLocales: [...loadedAugmentLocales],
        backgroundLocales,
        totalCount,
    })

    if (totalCount === 0) {
        logger.error('❌ 警告: 海克斯 OCR 数据库为空！请检查数据文件内容')
    }

    return AUGMENT_DATABASE
}

let paddleOcrService = null
let readPaddleTitle = null
let paddleOcrServicePromise = null
let koreanRecognizerPromise = null
let koreanRetryAfter = 0
let paddleOcrDisabled = false
let paddleOcrUnavailableLogged = false
let paddleOcrReadyLogged = false
let ocrQueue = Promise.resolve()
let AUGMENT_MATCH_ENTRIES = null

const PADDLE_OCR_RUNTIME_DIR_NAME = 'paddleocr'
const PADDLE_OCR_MAX_SIDE_LENGTH = 512
const PADDLE_OCR_MINIMUM_AREA_THRESHOLD = 24
const PADDLE_OCR_TEXT_PIXEL_THRESHOLD = 0.55
const PADDLE_OCR_PADDING_BOX_VERTICAL = 0.3
const PADDLE_OCR_PADDING_BOX_HORIZONTAL = 0.5
const PADDLE_OCR_RECOGNITION_IMAGE_HEIGHT = 48
const OCR_TITLE_ACTIVITY_SAMPLE = { width: 160, height: 50 }
const OCR_TITLE_FINGERPRINT_SIZE = { width: 16, height: 8 }
const OCR_TITLE_ACTIVE_BRIGHT_RATIO = 0.012
const OCR_TITLE_WEAK_BRIGHT_RATIO = 0.004
const OCR_TITLE_DARK_RATIO = 0.72
const OCR_TITLE_MAX_EXTRA_NORMALIZED_CHARS = 8
const AUGMENT_REROLL_BUTTON_SAMPLE = { width: 120, height: 48 }
const AUGMENT_REROLL_BUTTON_MIN_RATIO = 0.08
const AUGMENT_MUTED_REROLL_EDGE_MIN_CONTRAST = 7
const AUGMENT_REROLL_BUTTON_MIN_VISIBLE_SLOTS = 2

const MATCH_BLACKLIST = new Set([
    // 属性描述词
    '攻击', '防御', '生命', '法术', '魔法', '伤害', '护甲',
    '技能', '冷却', '移速', '暴击', '吸血', '穿透',
    // 功能描述词
    '功能', '能力', '效果', '被动', '主动', '额外',
    '持续', '提供', '增加', '获得', '造成',
])

const OCR_NAME_ALIASES = new Map([
    ['一板一眼', ['板一眼']],
])

const OCR_PUNCTUATION_PATTERN = /[\s"'“”‘’`.,，。:：;；!！?？、|｜/\\()[\]{}<>《》【】「」『』\-_=+~·•]/g

function bufferToArrayBuffer(buffer) {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
}

function stripYamlScalarQuotes(value) {
    const singleQuoted = /^'(.*)'$/.exec(value)
    if (singleQuoted) {
        return singleQuoted[1].replace(/''/g, "'")
    }

    const doubleQuoted = /^"(.*)"$/.exec(value)
    if (doubleQuoted) {
        return doubleQuoted[1].replace(/\\"/g, '"')
    }

    return value
}

function readPaddleOcrCharacterDictionary(ymlText) {
    const lines = String(ymlText || '').split(/\r?\n/)
    const startIndex = lines.findIndex(line => /^\s*character_dict:\s*$/.test(line))
    if (startIndex === -1) {
        throw new Error('PaddleOCR character_dict not found')
    }

    const characters = []
    for (let index = startIndex + 1; index < lines.length; index++) {
        const line = lines[index]
        if (/^\S/.test(line)) {
            break
        }

        const match = /^\s*-\s?(.*)$/.exec(line)
        if (match) {
            characters.push(stripYamlScalarQuotes(match[1]))
        }
    }

    if (characters.length === 0) {
        throw new Error('PaddleOCR character_dict is empty')
    }

    return ['', ...characters]
}

function getPaddleOcrResourceDirs() {
    const dirs = []
    const configuredDir = process.env.ARAMGG_PADDLEOCR_MODEL_DIR

    if (configuredDir) {
        dirs.push(configuredDir)
    }
    if (process.resourcesPath) {
        dirs.push(path.join(process.resourcesPath, PADDLE_OCR_RUNTIME_DIR_NAME))
    }

    dirs.push(path.join(process.cwd(), 'resources', PADDLE_OCR_RUNTIME_DIR_NAME))
    dirs.push(path.resolve(__dirname, '..', 'resources', PADDLE_OCR_RUNTIME_DIR_NAME))
    dirs.push(path.resolve(__dirname, '..', '..', 'resources', PADDLE_OCR_RUNTIME_DIR_NAME))

    return [...new Set(dirs)]
}

function getPaddleOcrModelPaths(korean = false) {
    if (process.env.ARAMGG_DISABLE_PADDLEOCR === '1') {
        return null
    }

    for (const runtimeDir of getPaddleOcrResourceDirs()) {
        const detModelPath = path.join(runtimeDir, 'det', 'inference.onnx')
        const recDir = path.join(runtimeDir, korean ? 'rec-ko' : 'rec')
        const recModelPath = path.join(recDir, 'inference.onnx')
        const recConfigPath = path.join(recDir, 'inference.yml')

        if ((korean || existsSync(detModelPath)) && existsSync(recModelPath) && existsSync(recConfigPath)) {
            return {
                runtimeDir,
                detModelPath,
                recModelPath,
                recConfigPath,
            }
        }
    }

    return null
}

function logPaddleOcrUnavailable(message) {
    if (paddleOcrUnavailableLogged) {
        return
    }

    paddleOcrUnavailableLogged = true
    logger.warn(`PaddleOCR unavailable, falling back to legacy OCR: ${message}`)
}

async function getPaddleOcrService() {
    if (paddleOcrDisabled) {
        return null
    }

    if (paddleOcrService) {
        return paddleOcrService
    }

    if (!paddleOcrServicePromise) {
        const modelPaths = getPaddleOcrModelPaths()
        if (!modelPaths) {
            paddleOcrDisabled = true
            logPaddleOcrUnavailable('model files are missing')
            return null
        }

        paddleOcrServicePromise = (async () => {
            ensureOnnxruntimeNativeDllPath(logger)
            const [{ PaddleOcrService }, ort] = await Promise.all([
                import('paddleocr'),
                import('onnxruntime-node'),
            ])
            const charactersDictionary = readPaddleOcrCharacterDictionary(
                readFileSync(modelPaths.recConfigPath, 'utf8')
            )
            const service = await PaddleOcrService.createInstance({
                // Keep small title tensors off the default all-core pools while
                // the game is rendering. Only these two Paddle sessions use it.
                ort: {
                    ...ort,
                    InferenceSession: {
                        create: model => ort.InferenceSession.create(model, { intraOpNumThreads: 2 }),
                    },
                },
                detection: {
                    modelBuffer: bufferToArrayBuffer(readFileSync(modelPaths.detModelPath)),
                    maxSideLength: PADDLE_OCR_MAX_SIDE_LENGTH,
                    minimumAreaThreshold: PADDLE_OCR_MINIMUM_AREA_THRESHOLD,
                    textPixelThreshold: PADDLE_OCR_TEXT_PIXEL_THRESHOLD,
                    paddingBoxVertical: PADDLE_OCR_PADDING_BOX_VERTICAL,
                    paddingBoxHorizontal: PADDLE_OCR_PADDING_BOX_HORIZONTAL,
                },
                recognition: {
                    modelBuffer: bufferToArrayBuffer(readFileSync(modelPaths.recModelPath)),
                    charactersDictionary,
                    imageHeight: PADDLE_OCR_RECOGNITION_IMAGE_HEIGHT,
                },
            })

            paddleOcrService = service
            if (service.recognitionSession) {
                readPaddleTitle = createTitleReader(ort, service.recognitionSession, charactersDictionary)
            }
            if (!paddleOcrReadyLogged) {
                paddleOcrReadyLogged = true
                logger.info('PaddleOCR service ready', {
                    runtimeDir: modelPaths.runtimeDir,
                    dictionarySize: charactersDictionary.length,
                    maxSideLength: PADDLE_OCR_MAX_SIDE_LENGTH,
                })
            }

            return service
        })().catch(error => {
            paddleOcrService = null
            paddleOcrServicePromise = null
            paddleOcrDisabled = true
            logPaddleOcrUnavailable(error.message)
            return null
        })
    }

    return await paddleOcrServicePromise
}

async function getKoreanRecognizer() {
    if (Date.now() < koreanRetryAfter) return null
    if (!koreanRecognizerPromise) {
        koreanRecognizerPromise = (async () => {
            const paths = getPaddleOcrModelPaths(true)
            if (!paths) throw new Error('Korean PaddleOCR model files unavailable')
            ensureOnnxruntimeNativeDllPath(logger)
            const dictionary = readPaddleOcrCharacterDictionary(readFileSync(paths.recConfigPath, 'utf8'))
            return createKoreanTitleRecognizer(paths.recModelPath, dictionary)
        })().catch(error => {
            koreanRecognizerPromise = null
            koreanRetryAfter = Date.now() + 30000
            logger.warn('Korean PaddleOCR initialization failed:', error.message)
            return null
        })
    }
    return koreanRecognizerPromise
}

async function resetKoreanRecognizer() {
    const service = await koreanRecognizerPromise
    koreanRecognizerPromise = null
    await service?.destroy().catch(error => logger.debug('Korean PaddleOCR cleanup failed:', error.message))
}

async function resetPaddleOcrService() {
    const service = paddleOcrService
    readPaddleTitle = null
    paddleOcrService = null
    paddleOcrServicePromise = null

    if (!service || typeof service.destroy !== 'function') {
        return
    }

    try {
        await service.destroy()
    } catch (error) {
        logger.debug('Failed to destroy PaddleOCR service:', error.message)
    }
}

async function readPreparedTitles(prepared, layout, localeHint, allowDirect = true) {
    return await enqueueOcr(async () => {
        if (localeHint === 'ko-KR') {
            const texts = await (await getKoreanRecognizer())?.recognize(prepared)
            return texts && { texts, direct: true }
        }
        const service = await getPaddleOcrService()
        if (!service) return null

        // Modern frames have tight, centered title rows. Only bypass text
        // detection if every new row reads as an exact, confident local title.
        if (allowDirect && layout.modern && readPaddleTitle) {
            const database = await initAugmentDatabase(localeHint)
            const entries = getAugmentMatchEntries(database)
            const texts = []
            try {
                for (const row of prepared.rowBounds) {
                    const { text, confidence } = await readPaddleTitle(prepared, row)
                    const name = normalizeOcrText(text)
                    if (!(confidence >= 0.9) || !name ||
                        !entries.some(entry => entry.locale === localeHint && entry.normalizedName === name)) break
                    texts.push(text)
                }
                if (texts.length === prepared.rowBounds.length) return { texts, direct: true }
            } catch (error) {
                readPaddleTitle = null
                logger.warn('Direct PaddleOCR title read failed, using ordered detection', error.message)
            }
        }
        // The detector scales the whole stack. Preserve the original geometry
        // on uncertain rerolls rather than detecting a differently sized strip.
        if (prepared.rowBounds.length !== layout.slotCount) return { retryFullStack: true }
        const { width, height, buffer } = prepared
        const items = await service.recognize({
            width, height, data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
        })
        return { texts: extractPaddleOcrSlotTexts(items, prepared.rowBounds), direct: false }
    })
}

/**
 * 将调用方传入的图片输入统一成 Buffer。
 * 运行时截图传 Buffer，IPC 和测试脚本通常传图片路径。
 */
function resolveImageBuffer(imageInput) {
    if (isRawImageInput(imageInput) && imageInput.channels === 4 &&
        imageInput.width > 0 && imageInput.height > 0 &&
        imageInput.buffer.length === imageInput.width * imageInput.height * 4) {
        return { buffer: imageInput.buffer, sourceType: 'rgba', sourcePath: null }
    }
    if (Buffer.isBuffer(imageInput)) {
        return {
            buffer: imageInput,
            sourceType: 'buffer',
            sourcePath: null,
        }
    }

    if (typeof imageInput === 'string' && imageInput.trim() !== '') {
        return {
            buffer: readFileSync(imageInput),
            sourceType: 'path',
            sourcePath: imageInput,
        }
    }

    return {
        buffer: null,
        sourceType: 'unknown',
        sourcePath: null,
    }
}

function isRawImageInput(value) {
    return !!value &&
        Buffer.isBuffer(value.buffer) &&
        Number.isInteger(value.width) &&
        Number.isInteger(value.height) &&
        Number.isInteger(value.channels)
}

function sharpFromImage(imageInput) {
    if (isRawImageInput(imageInput)) {
        return sharp(imageInput.buffer, {
            raw: {
                width: imageInput.width,
                height: imageInput.height,
                channels: imageInput.channels,
            },
        })
    }

    return sharp(imageInput)
}

async function decodeImageToRaw(imageBuffer) {
    if (isRawImageInput(imageBuffer)) return imageBuffer
    const { data, info } = await sharp(imageBuffer)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

    return {
        buffer: data,
        width: info.width,
        height: info.height,
        channels: info.channels,
    }
}

/**
 * RGB 转 HSV（正确的 HSV 计算，不是 HSL）
 */
function rgbToHsv(r, g, b) {
    r /= 255
    g /= 255
    b /= 255

    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const delta = max - min

    let h = 0
    let s = 0
    let v = max

    // 计算饱和度 S
    if (max !== 0) {
        s = delta / max
    }

    // 计算色相 H
    if (delta !== 0) {
        if (max === r) {
            h = ((g - b) / delta + (g < b ? 6 : 0)) / 6
        } else if (max === g) {
            h = ((b - r) / delta + 2) / 6
        } else {
            h = ((r - g) / delta + 4) / 6
        }
    }

    return [
        Math.round(h * 360),  // H: 0-360
        Math.round(s * 100),  // S: 0-100
        Math.round(v * 100)   // V: 0-100
    ]
}

/**
 * 检测图像中的海克斯卡片位置
 *
 * 【暂时跳过】颜色检测逻辑
 * 原方案在实际使用中误检率高，已改为OCR方案
 *
 * @param {Buffer} imageBuffer - 图像缓冲区
 * @returns {Promise<Array>} 返回空数组（由OCR逻辑处理）
 */
async function detectAugmentCards(imageBuffer) {
    try {
        logger.info(`📝 【信息】检测海克斯卡片 - 使用OCR方案（跳过颜色检测）`)
        // 实际检测工作由 recognizeAugmentsFromImage() 通过OCR处理
        return []
    } catch (error) {
        logger.error('❌ 海克斯卡片检测失败:', error)
        return []
    }
}

/**
 * 【已弃用 - OCR方案中不需要】
 * 分割合并在一起的卡片区域
 * 仅保留代码以便后续参考，不再被调用
 */
function splitMergedCards_DEPRECATED(cards, screenWidth, screenHeight, minWidth, minHeight, maxWidth, maxHeight) {
    const result = []

    for (const card of cards) {
        // 尝试分割成3张卡片
        const estimatedCardWidth = card.width / 3
        const estimatedCardHeight = card.height

        logger.info(`  分割: ${card.rarity} (${card.width}x${card.height}) 分割成3张，每张约 ${Math.round(estimatedCardWidth)}x${Math.round(estimatedCardHeight)}`)

        let validSplits = 0
        for (let i = 0; i < 3; i++) {
            const splitCard = {
                ...card,
                x: card.x + (i * estimatedCardWidth),
                width: estimatedCardWidth,
            }

            // 检查分割后的卡片是否在有效范围内
            if (splitCard.width >= minWidth && splitCard.width <= maxWidth &&
                splitCard.height >= minHeight && splitCard.height <= maxHeight) {
                logger.info(`    ✅ 分割卡片 ${i + 1}: 有效尺寸 ${Math.round(splitCard.width)}x${Math.round(splitCard.height)}`)
                result.push(splitCard)
                validSplits++
            } else {
                logger.info(`    ⚠️ 分割卡片 ${i + 1}: 无效尺寸 ${Math.round(splitCard.width)}x${Math.round(splitCard.height)}`)
            }
        }

        if (validSplits === 0) {
            // 如果分割没有得到有效卡片，保留原始卡片（稍后会被验证拒绝）
            logger.info(`    分割失败，保留原始卡片`)
            result.push(card)
        }
    }

    return result
}

/**
 * 【已弃用 - OCR方案中不需要】
 * 验证和优化检测到的卡片
 * 仅保留代码以便后续参考，不再被调用
 */
function validateAndOptimizeCards_DEPRECATED(cards, screenWidth, screenHeight) {
    if (cards.length === 0) {
        return []
    }

    // 按 x 坐标排序
    cards.sort((a, b) => a.x - b.x)

    // ✅ 步骤1：检查卡片宽度一致性
    const widths = cards.map(c => c.width)
    const maxWidth = Math.max(...widths)
    const minWidth = Math.min(...widths)
    const widthConsistency = minWidth / maxWidth

    if (widthConsistency < 0.85) {
        logger.info(`⚠️ 卡片宽度不一致（最小/最大 = ${widthConsistency.toFixed(2)} < 0.85），可能不是海克斯卡片`)
        return []
    }
    logger.info(`✓ 卡片宽度一致（比例: ${widthConsistency.toFixed(2)} >= 0.85）`)

    // ✅ 步骤1b：检查卡片Y坐标一致性（真实卡片在同一行）
    const yPositions = cards.map(c => c.y)
    const maxY = Math.max(...yPositions)
    const minY = Math.min(...yPositions)
    const yRange = maxY - minY

    // 真实海克斯的3张卡片应该在近似相同的垂直位置（允许少量偏差）
    // 但如果Y偏差太大（> 100px），说明卡片来自不同的UI层，可能是误检
    if (yRange > 100) {
        logger.info(`⚠️ 卡片Y坐标差异过大（范围: ${yRange}px > 100px），可能不是海克斯卡片`)
        return []
    }
    logger.info(`✓ 卡片Y坐标一致（范围: ${yRange}px <= 100px）`)

    // ✅ 步骤2：如果少于3张卡片，直接返回空
    if (cards.length < 3) {
        logger.info(`⚠️ 检测到 ${cards.length} 张卡片，少于3张，不符合海克斯选择界面`)
        return []  // ✅ 严格要求3张
    }

    // ✅ 步骤3：处理不同数量的候选卡片

    // 如果超过3张，检查是否是重叠的颜色层（位置相近）
    if (cards.length > 3) {
        logger.info(`⚠️ 检测到 ${cards.length} 张候选卡片，检查是否是多颜色层重叠...`)

        // 检查候选卡片的位置分布：真正的海克斯卡片应该分布在屏幕中央，且彼此相距约 300-400px
        // 首先尝试从白色边框卡片中选择（最可靠）
        const whiteCards = cards.filter(c => c.color === 'white')

        if (whiteCards.length >= 3) {
            // 如果有足够的白色卡片，只使用白色卡片
            logger.info(`✨ 检测到 ${whiteCards.length} 张白色边框卡片，使用白色优先策略`)
            cards = whiteCards.slice(0, 3)
        } else if (whiteCards.length > 0 && cards.length <= 6) {
            // 如果白色不足但不超过6张，可能是白色+其他颜色的混合
            // 检查卡片的x坐标分布，看是否确实是3个不同的位置
            cards.sort((a, b) => a.x - b.x)

            // 计算卡片之间的距离
            const distances = []
            for (let i = 1; i < cards.length; i++) {
                distances.push(cards[i].x - cards[i-1].x)
            }

            const avgDistance = distances.reduce((a, b) => a + b, 0) / distances.length
            const distanceVar = distances.map(d => Math.abs(d - avgDistance) / avgDistance)

            // 如果距离分布相对均匀（< 80%差异），说明这些卡片可能是同一组的多色层
            if (distanceVar.every(v => v < 0.8)) {
                logger.info(`✨ 候选卡片位置分布均匀（距离标准差 < 80%），尝试智能选择...`)

                // 将卡片分成3组，每组选择最佳代表
                const third = Math.floor(cards.length / 3)
                const groups = [
                    cards.slice(0, third),
                    cards.slice(third, third * 2),
                    cards.slice(third * 2)
                ]

                const selectedCards = groups.map((group, idx) => {
                    // 优先选择白色
                    const whiteInGroup = group.filter(c => c.color === 'white')
                    if (whiteInGroup.length > 0) {
                        return whiteInGroup[0]
                    }
                    // 否则选择宽度最大的
                    return group.reduce((a, b) => a.width > b.width ? a : b)
                })

                cards = selectedCards
                logger.info(`✨ 智能选择完成，得到 3 张卡片`)
            } else {
                // 距离分布不均匀，说明这不是真正的3张卡片
                logger.info(`⚠️ 候选卡片位置分布不均匀（距离标准差 >= 80%），可能不是海克斯界面`)
                return []
            }
        } else {
            // 超过6张或完全没有白色卡片，直接拒绝
            logger.info(`❌ 候选卡片过多（${cards.length} > 6）或缺少白色边框，不符合海克斯界面特征`)
            return []
        }
    }

    // 现在应该正好是3张了（或少于3张已被拒绝）
    if (cards.length === 3) {
        // ✅ 核心验证1：必须检测到多种颜色（是真实海克斯的标志）
        const colorSet = new Set(cards.map(c => c.color))
        const colorList = Array.from(colorSet)

        if (colorSet.size < 2) {
            // 单色卡片很可能是误检（比如菜单背景、UI等）
            logger.info(`⚠️ 单色卡片（仅${colorList[0]}），不符合海克斯特征。拒绝`)
            return []
        }

        logger.info(`✓ 多颜色卡片（${colorList.join(', ')}），符合海克斯特征`)

        const spacing = [
            cards[1].x - (cards[0].x + cards[0].width),
            cards[2].x - (cards[1].x + cards[1].width),
        ]

        // 如果有真实的间距（不是负数或太小），进行验证
        if (spacing[0] > 0 && spacing[1] > 0) {
            const avgSpacing = (spacing[0] + spacing[1]) / 2
            const spacingVar1 = Math.abs(spacing[0] - avgSpacing) / avgSpacing
            const spacingVar2 = Math.abs(spacing[1] - avgSpacing) / avgSpacing

            // ✅ 放宽间距要求：< 50%
            if (spacingVar1 < 0.5 && spacingVar2 < 0.5) {
                logger.info(`✅ 卡片验证通过：尺寸一致、位置正中央、间距均匀`)
                return cards.slice(0, 3)  // ✅ 只返回前3张
            } else {
                logger.info(`⚠️ 卡片间距不均匀（差异: ${(Math.max(spacingVar1, spacingVar2)*100).toFixed(1)}% > 50%）`)
                return []
            }
        } else {
            // 如果没有真实间距（分割出来的卡片），只检查尺寸一致性和位置
            logger.info(`✅ 卡片验证通过（分割卡片）：尺寸一致、位置正中央`)
            return cards.slice(0, 3)  // ✅ 接受分割出来的卡片
        }
    } else {
        // 少于3张
        logger.info(`⚠️ 卡片数量不足: ${cards.length} < 3`)
        return []
    }
}

/**
 * 在像素数据中扫描特定颜色（使用 HSV 或 RGB 备用方案）
 */
function scanForColor(pixels, width, height, channels, colorRange, step) {
    const regions = []
    const colorPixels = new Set()

    // 找出所有符合颜色范围的像素
    // 优先使用 HSV，如果失败则使用 RGB
    const useHsv = colorRange.h && colorRange.s && colorRange.v

    for (let i = 0; i < pixels.length; i += channels * step) {
        const r = pixels[i]
        const g = pixels[i + 1]
        const b = pixels[i + 2]

        let isMatch = false

        if (useHsv) {
            // HSV 匹配
            const [h, s, v] = rgbToHsv(r, g, b)

            // 处理红色的 H 值绕圈情况（0-30 和 330-360 都表示红色）
            let hMatch = false
            if (colorRange.h[0] > colorRange.h[1]) {
                // 绕圈情况（如 [330, 30]）
                hMatch = h >= colorRange.h[0] || h <= colorRange.h[1]
            } else {
                hMatch = h >= colorRange.h[0] && h <= colorRange.h[1]
            }

            const sMatch = s >= colorRange.s[0] && s <= colorRange.s[1]
            const vMatch = v >= colorRange.v[0] && v <= colorRange.v[1]

            isMatch = hMatch && sMatch && vMatch
        }

        // RGB 备用方案（如果 HSV 不匹配且有 RGB 备用）
        if (!isMatch && colorRange.rgbFallback) {
            const rbg = colorRange.rgbFallback
            isMatch = r >= rbg.r[0] && r <= rbg.r[1] &&
                     g >= rbg.g[0] && g <= rbg.g[1] &&
                     b >= rbg.b[0] && b <= rbg.b[1]
        }

        if (isMatch) {
            colorPixels.add(i / channels)
        }
    }

    // ✅ 根据像素集合形成区域 - 更严格的阈值
    const minPixels = colorRange.minPixels || 200
    if (colorPixels.size > minPixels) {
        const bounds = findBounds(colorPixels, width)
        if (bounds) {
            regions.push(bounds)
        }
    } else if (colorPixels.size > 0) {
        logger.info(`⚠️ 颜色 ${colorRange.name} 检测到 ${colorPixels.size} 像素，少于最少要求 ${minPixels}，排除`)
    }

    return regions
}

/**
 * 找出像素集合的边界
 */
function findBounds(pixelSet, width) {
    let minX = Infinity, maxX = -Infinity
    let minY = Infinity, maxY = -Infinity

    for (const pixelIndex of pixelSet) {
        const x = pixelIndex % width
        const y = Math.floor(pixelIndex / width)

        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
    }

    return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
    }
}

function normalizeOcrText(value) {
    return String(value || '')
        .normalize('NFKC')
        .replace(OCR_PUNCTUATION_PATTERN, '')
}

function clampRegion(region, imageWidth, imageHeight) {
    const left = Math.max(0, Math.min(imageWidth - 1, Math.round(region.left)))
    const top = Math.max(0, Math.min(imageHeight - 1, Math.round(region.top)))
    const right = Math.max(left + 1, Math.min(imageWidth, Math.round(region.left + region.width)))
    const bottom = Math.max(top + 1, Math.min(imageHeight, Math.round(region.top + region.height)))

    return {
        left,
        top,
        width: right - left,
        height: bottom - top,
    }
}

function createIndividualTitleRegions(width, height, layout = LEGACY_THREE_CARD_LAYOUT) {
    const { cardWidth, cardGap, groupLeft } = getAugmentCardGeometry(width, layout)

    return Array.from({ length: layout.slotCount }, (_, index) => ({
        name: `card-title-${index + 1}`,
        left: groupLeft + index * (cardWidth + cardGap) + cardWidth * 0.08,
        top: height * (layout.modern ? 0.38 : 0.37),
        width: cardWidth * 0.84,
        height: height * (layout.modern ? 0.05 : 0.07),
        scale: 3,
        threshold: 170,
        invert: true,
        psm: 'SINGLE_LINE',
    }))
}

function createPaddleOcrTitleRegions(width, height, layout) {
    const { cardWidth, cardGap, groupLeft } = getAugmentCardGeometry(width, layout)

    return Array.from({ length: layout.slotCount }, (_, index) => ({
        name: `paddleocr-card-title-${index + 1}`,
        left: groupLeft + index * (cardWidth + cardGap) + cardWidth * 0.02,
        top: height * (layout.modern ? 0.375 : 0.35),
        width: cardWidth * 0.96,
        height: height * (layout.modern ? 0.052 : 0.095),
        scale: 3,
        sharpen: layout.modern,
    }))
}

function createAugmentRerollButtonRegions(width, height, layout) {
    const { cardWidth, cardGap, groupLeft } = getAugmentCardGeometry(width, layout)

    return Array.from({ length: layout.slotCount }, (_, index) => ({
        name: `augment-reroll-button-${index + 1}`,
        left: groupLeft + index * (cardWidth + cardGap) + cardWidth * (layout.modern ? 0.37 : 0.56),
        top: height * (layout.modern ? 0.695 : 0.63),
        width: cardWidth * (layout.modern ? 0.29 : 0.34),
        height: height * (layout.modern ? 0.05 : 0.045),
    }))
}

function createOcrRegions(width, height) {
    const { groupWidth, groupLeft } = getAugmentCardGeometry(width, LEGACY_THREE_CARD_LAYOUT)
    const individualTitleRegions = createIndividualTitleRegions(width, height)

    const titleStack = {
        name: 'card-title-stack',
        type: 'title-stack',
        regions: individualTitleRegions,
        psm: 'SPARSE_TEXT',
    }

    const titleBand = {
        name: 'card-title-band',
        left: groupLeft - width * 0.01,
        top: height * 0.355,
        width: groupWidth + width * 0.02,
        height: height * 0.095,
        scale: 2.5,
        threshold: 145,
        invert: true,
        psm: 'SPARSE_TEXT',
    }

    const individualTitleGroup = {
        name: 'card-title-individual-group',
        type: 'individual-title-group',
        regions: individualTitleRegions,
        psm: 'SINGLE_LINE',
    }

    const textBand = {
        name: 'card-text-band',
        left: width * 0.18,
        top: height * 0.31,
        width: width * 0.64,
        height: height * 0.25,
        scale: 1.8,
        threshold: false,
        invert: false,
        psm: 'SPARSE_TEXT',
        slowFallback: true,
    }

    const legacyBand = width >= 2400
        ? {
            name: 'legacy-wide-band',
            left: width * 0.25,
            top: height * 0.4,
            width: width * 0.5,
            height: height * 0.15,
            scale: 1.8,
            threshold: false,
            invert: false,
            psm: 'SPARSE_TEXT',
            slowFallback: true,
        }
        : {
            name: 'legacy-game-band',
            left: width * 0.15,
            top: height * 0.25,
            width: width * 0.7,
            height: height * 0.25,
            scale: 1.6,
            threshold: false,
            invert: false,
            psm: 'SPARSE_TEXT',
            slowFallback: true,
        }

    return [titleStack, titleBand, individualTitleGroup, textBand, legacyBand]
}

async function prepareRawOcrRegion(imageBuffer, region, imageWidth, imageHeight) {
    const rect = clampRegion(region, imageWidth, imageHeight)
    const scale = region.scale || 1
    const targetWidth = Math.max(1, Math.round(rect.width * scale))
    const targetHeight = Math.max(1, Math.round(rect.height * scale))
    const pipeline = sharpFromImage(imageBuffer)
        .extract(rect)
        .resize({
            width: targetWidth,
            height: targetHeight,
            fit: 'fill',
        })
    if (region.sharpen) pipeline.sharpen()
    const { data, info } = await pipeline.ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

    return {
        rect,
        width: targetWidth,
        height: targetHeight,
        buffer: data,
        channels: info.channels,
    }
}

async function createTitleFingerprint(imageInput) {
    const { data } = await sharpFromImage(imageInput)
        .resize({
            width: OCR_TITLE_FINGERPRINT_SIZE.width,
            height: OCR_TITLE_FINGERPRINT_SIZE.height,
            fit: 'fill',
        })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true })

    const mean = data.reduce((total, value) => total + value, 0) / Math.max(1, data.length)
    let hex = ''

    for (let index = 0; index < data.length; index += 4) {
        let nibble = 0
        for (let bit = 0; bit < 4; bit++) {
            const value = data[index + bit] ?? 0
            if (value >= mean) {
                nibble |= 1 << (3 - bit)
            }
        }
        hex += nibble.toString(16)
    }

    return hex
}

async function composeStackedTitleRows(preparedRows, minRowGap = 10) {
    if (preparedRows.length === 0) {
        const empty = await sharp({
            create: {
                width: 1,
                height: 1,
                channels: 4,
                background: '#ffffff',
            },
        }).raw().toBuffer({ resolveWithObject: true })
        return {
            rect: { left: 0, top: 0, width: 1, height: 1 },
            width: 1,
            height: 1,
            buffer: empty.data,
            channels: empty.info.channels,
            rowBounds: [],
            rowFingerprints: [],
        }
    }

    const rowFingerprints = await Promise.all(
        preparedRows.map(row => createTitleFingerprint({
            buffer: row.buffer,
            width: row.width,
            height: row.height,
            channels: row.channels,
        }))
    )
    const rowGap = Math.max(minRowGap, Math.round(preparedRows[0].height * 0.18))
    const width = Math.max(...preparedRows.map(row => row.width))
    const height = preparedRows.reduce((total, row) => total + row.height, 0) + rowGap * (preparedRows.length - 1)
    const bounds = preparedRows.reduce((acc, row) => {
        const right = row.rect.left + row.rect.width
        const bottom = row.rect.top + row.rect.height
        return {
            left: Math.min(acc.left, row.rect.left),
            top: Math.min(acc.top, row.rect.top),
            right: Math.max(acc.right, right),
            bottom: Math.max(acc.bottom, bottom),
        }
    }, { left: Infinity, top: Infinity, right: 0, bottom: 0 })

    let top = 0
    const rowBounds = []
    const composites = preparedRows.map(row => {
        const rowTop = top
        const composite = {
            input: row.buffer,
            raw: {
                width: row.width,
                height: row.height,
                channels: row.channels,
            },
            left: Math.max(0, Math.round((width - row.width) / 2)),
            top,
        }
        rowBounds.push({
            slot: rowBounds.length,
            top: rowTop,
            bottom: rowTop + row.height,
        })
        top += row.height + rowGap
        return composite
    })

    const { data, info } = await sharp({
        create: {
            width,
            height,
            channels: 4,
            background: '#ffffff',
        },
    })
        .composite(composites)
        .raw()
        .toBuffer({ resolveWithObject: true })

    return {
        rect: {
            left: bounds.left,
            top: bounds.top,
            width: bounds.right - bounds.left,
            height: bounds.bottom - bounds.top,
        },
        width,
        height,
        buffer: data,
        channels: info.channels,
        rowBounds,
        rowFingerprints,
    }
}

async function preparePaddleOcrStackedTitleRegion(imageBuffer, regions) {
    const preparedRows = await Promise.all(
        regions.map(region => prepareRawOcrRegion(imageBuffer, region, imageBuffer.width, imageBuffer.height))
    )

    return await composeStackedTitleRows(preparedRows, 24)
}

function getPaddleOcrItemCenterY(item) {
    const box = item?.box
    if (Array.isArray(box)) {
        const points = box.filter(point => Array.isArray(point) && point.length >= 2)
        if (points.length > 0) {
            return points.reduce((total, point) => total + (Number(point[1]) || 0), 0) / points.length
        }
    }

    if (box && typeof box === 'object') {
        const y = Number(box.y ?? box.top ?? box.y0 ?? 0)
        const height = Number(box.height ?? (Number(box.y1 ?? 0) - y))
        return y + Math.max(0, height) / 2
    }

    return Number.NaN
}

function extractPaddleOcrSlotTexts(items = [], rowBounds = []) {
    return rowBounds.map(row => items
        .filter(item => {
            const centerY = getPaddleOcrItemCenterY(item)
            return Number.isFinite(centerY) && centerY >= row.top && centerY <= row.bottom
        })
        .map(item => String(item.text || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' ')
        .trim())
}

export async function buildOrderedTitleAugmentResult(slotTexts, rowFingerprints, groupRegion, engine, localeHint) {
    const augments = []
    const seenIds = new Set()
    const slotDiagnostics = []
    const slots = []
    for (const [index] of (groupRegion.regions || []).entries()) {
        const text = slotTexts[index]?.trim() || ''
        const tied = []
        const matches = text ? await matchAugmentDatabase(text, localeHint, tied) : []
        slots.push({ text, matches, tied })
    }

    // 马来西亚中文的「坚定不移」有白银和黄金两张卡。只用同轮两张不同卡的完整标题作旁证。
    const peers = slots.flatMap(({ text, matches }) =>
        matches.length === 1 && normalizeOcrText(text) === normalizeOcrText(matches[0].matchName) ? matches : [])
    const sharedRarity = new Set(peers.map(peer => peer.id)).size >= 2
        && peers.every(peer => peer.rarity === peers[0].rarity) ? peers[0].rarity : null

    for (const [index, { text: rawText, matches, tied }] of slots.entries()) {
        const titleFingerprint = rowFingerprints[index] || null
        if (rawText === '') {
            slotDiagnostics.push({ slot: index, text: '', matchedId: null, titleFingerprint, ocrEngine: engine })
            logger.debug(`  ${engine} ordered title ${index + 1}: empty`)
            continue
        }

        if (tied.length && sharedRarity && sharedRarity !== 'unknown') {
            const sameRarity = tied.filter(candidate => candidate.rarity === sharedRarity)
            if (sameRarity.length === 1) matches.push(sameRarity[0])
        }
        const match = matches.find(augment => {
            const id = String(augment.id)
            return !seenIds.has(id)
        })

        if (!match || !isLikelyTitleSlotText(rawText, match)) {
            slotDiagnostics.push({
                slot: index,
                text: rawText.slice(0, 80),
                matchedId: null,
                rejectedMatchedId: match?.id ?? null,
                rejectReason: match ? 'non-title-text' : null,
                titleFingerprint,
                ocrEngine: engine,
            })
            logger.debug(`  ${engine} ordered title ${index + 1}: no augment match`)
            continue
        }

        slotDiagnostics.push({
            slot: index,
            text: rawText.slice(0, 80),
            matchedId: match.id,
            matchedName: match.name,
            titleFingerprint,
            ocrEngine: engine,
        })
        seenIds.add(String(match.id))
        augments.push({
            ...match,
            detectedSlot: index,
            ocrEngine: engine,
        })
        logger.debug(`  ${engine} ordered title ${index + 1}: ${match.name} (${match.id})`)
    }

    return {
        augments,
        slotDiagnostics,
    }
}

export function isLikelyTitleSlotText(rawText, match) {
    const normalizedText = normalizeOcrText(rawText)
    const normalizedName = normalizeOcrText(match?.matchName || match?.name)

    if (!normalizedText || !normalizedName) {
        return false
    }

    return normalizedText.length <= normalizedName.length + OCR_TITLE_MAX_EXTRA_NORMALIZED_CHARS
}

// Only the preceding native frame's small crops survive. The layout is still
// detected every time, and OCR text is re-matched against the current data.
let previousSelection = null

function copyRegions(frame, regions) {
    return regions.map(region => {
        const rect = clampRegion(region, frame.width, frame.height)
        const rowBytes = rect.width * frame.channels
        const pixels = Buffer.allocUnsafe(rowBytes * rect.height)
        for (let y = 0; y < rect.height; y++) {
            const start = ((rect.top + y) * frame.width + rect.left) * frame.channels
            frame.buffer.copy(pixels, y * rowBytes, start, start + rowBytes)
        }
        return pixels
    })
}

function sameRegions(current, previous) {
    return previous && current.every((pixels, slot) => pixels.equals(previous[slot]))
}

async function readPaddleOcrTitleAugments(imageBuffer, groupRegion, layout, localeHint, observation, previous) {
    const startedAt = performance.now()
    const regions = createPaddleOcrTitleRegions(imageBuffer.width, imageBuffer.height, layout)
    const slotTexts = regions.map(() => '')
    const rowFingerprints = regions.map(() => null)
    const pending = []
    if (observation) {
        observation.titles = copyRegions(imageBuffer, regions)
        observation.localeHint = localeHint
    }
    for (const slot of regions.keys()) {
        const cached = previous?.localeHint === localeHint && previous.rows[slot]
        if (cached && observation.titles[slot].equals(previous.titles[slot])) {
            slotTexts[slot] = cached.text
            rowFingerprints[slot] = cached.fingerprint
        } else {
            pending.push(slot)
        }
    }
    let prepared = pending.length
        ? await preparePaddleOcrStackedTitleRegion(imageBuffer, pending.map(slot => regions[slot]))
        : null
    const prepareMs = performance.now() - startedAt

    const ocrStartedAt = performance.now()
    let read = prepared ? await readPreparedTitles(prepared, layout, localeHint) : { texts: [], direct: false }
    if (read?.retryFullStack) {
        pending.splice(0, pending.length, ...regions.keys())
        prepared = await preparePaddleOcrStackedTitleRegion(imageBuffer, regions)
        read = await readPreparedTitles(prepared, layout, localeHint, false)
    }
    const ocrMs = performance.now() - ocrStartedAt
    if (!read) {
        return null
    }

    const extractStartedAt = performance.now()
    if (prepared) {
        pending.forEach((slot, index) => {
            slotTexts[slot] = read.texts[index] || ''
            rowFingerprints[slot] = prepared.rowFingerprints[index]
        })
    }
    const extractMs = performance.now() - extractStartedAt

    const matchStartedAt = performance.now()
    const result = await buildOrderedTitleAugmentResult(slotTexts, rowFingerprints, groupRegion, 'paddleocr', localeHint)
    result.reusedTitles = regions.length - pending.length
    result.directTitles = read.direct ? pending.length : 0
    if (observation) {
        observation.rows = slotTexts.map((text, slot) => {
            const match = result.augments.find(item => item.detectedSlot === slot)
            return match && normalizeOcrText(text) === normalizeOcrText(match.matchName || match.name)
                ? { text, fingerprint: rowFingerprints[slot] } : null
        })
        previousSelection = observation
    }
    const matchMs = performance.now() - matchStartedAt
    const totalMs = performance.now() - startedAt

    const logPayload = {
        localeHint,
        totalMs: Number(totalMs.toFixed(1)),
        prepareMs: Number(prepareMs.toFixed(1)),
        ocrMs: Number(ocrMs.toFixed(1)),
        extractMs: Number(extractMs.toFixed(1)),
        matchMs: Number(matchMs.toFixed(1)),
        directTitles: result.directTitles,
        reusedTitles: result.reusedTitles,
        matchedCount: result.augments.length,
        slotTexts: slotTexts.map(text => text.slice(0, 80)),
    }

    if (totalMs > 220) {
        logger.info('PaddleOCR ordered title stack slow', logPayload)
    } else {
        logger.debug('PaddleOCR ordered title stack completed', logPayload)
    }

    if (result.augments.length === 0) {
        logger.debug('PaddleOCR ordered title stack had no augment matches', logPayload)
    }

    return result
}

async function readStackedTitleAugments(imageBuffer, groupRegion, layout, observation, previous) {
    const localeHint = await resolveGameOcrLocaleHint() || getDataLocale()
    try {
        const paddleResult = await readPaddleOcrTitleAugments(imageBuffer, groupRegion, layout, localeHint, observation, previous)
        if (paddleResult) {
            return paddleResult
        }
    } catch (error) {
        if (localeHint === 'ko-KR') {
            koreanRetryAfter = Date.now() + 30000
            await resetKoreanRecognizer()
            logger.warn('Korean PaddleOCR recognition failed:', error.message)
        } else {
            paddleOcrDisabled = true
            await resetPaddleOcrService()
            logPaddleOcrUnavailable(error.message)
        }
    }

    return {
        augments: [],
        slotDiagnostics: (groupRegion.regions || []).map((_, slot) => ({
            slot,
            text: '',
            matchedId: null,
            titleFingerprint: null,
            ocrEngine: 'paddleocr',
            rejectReason: 'paddleocr-unavailable',
        })),
    }
}

async function measureTitleRegionActivity(imageBuffer, region, imageWidth, imageHeight, korean) {
    const rect = clampRegion(region, imageWidth, imageHeight)
    const { data, info } = await sharpFromImage(imageBuffer)
        .extract(rect)
        .resize({
            width: OCR_TITLE_ACTIVITY_SAMPLE.width,
            height: OCR_TITLE_ACTIVITY_SAMPLE.height,
            fit: 'fill',
        })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

    const channels = info.channels || 3
    const pixelCount = data.length / channels
    let brightPixels = 0
    let darkPixels = 0

    for (let offset = 0; offset < data.length; offset += channels) {
        const r = data[offset]
        const g = data[offset + 1]
        const b = data[offset + 2]
        const max = Math.max(r, g, b)

        // Downscaling thin Hangul strokes blends the lettering into the dark card.
        if (korean ? (r > 115 && g > 115 && b > 95) : (r > 180 && g > 180 && b > 170)) {
            brightPixels++
        }
        if (max < 55) {
            darkPixels++
        }
    }

    return {
        brightRatio: brightPixels / pixelCount,
        darkRatio: darkPixels / pixelCount,
    }
}

function currentGateLocale() {
    return tryNormalizeDataLocale(process.env.ARAMGG_OCR_LOCALE) || cachedGameOcrLocaleHint || getDataLocale()
}

async function getAugmentTitleActivity(imageBuffer, width, height, layout) {
    const locale = currentGateLocale()
    const titleRegions = createIndividualTitleRegions(width, height, layout)
    const samples = await Promise.all(
        titleRegions.map(region => measureTitleRegionActivity(imageBuffer, region, width, height, locale === 'ko-KR'))
    )
    const strongTitleRegions = samples.filter(sample => sample.brightRatio >= OCR_TITLE_ACTIVE_BRIGHT_RATIO).length
    const weakCardRegions = samples.filter(sample =>
        sample.brightRatio >= OCR_TITLE_WEAK_BRIGHT_RATIO && sample.darkRatio >= OCR_TITLE_DARK_RATIO
    ).length
    const likely = strongTitleRegions >= 2 || weakCardRegions >= 2

    logger.debug(`OCR title activity: likely=${likely}, strong=${strongTitleRegions}, weak=${weakCardRegions}, samples=${samples.map(sample => `${(sample.brightRatio * 100).toFixed(2)}%/${(sample.darkRatio * 100).toFixed(1)}%`).join(', ')}`)

    return {
        likely,
        strongTitleRegions,
        weakCardRegions,
        samples,
    }
}

async function measureRerollButtonRegion(imageBuffer, region, imageWidth, imageHeight, layout) {
    const rect = clampRegion(region, imageWidth, imageHeight)
    const { data, info } = await sharpFromImage(imageBuffer)
        .extract(rect)
        .resize({
            width: AUGMENT_REROLL_BUTTON_SAMPLE.width,
            height: AUGMENT_REROLL_BUTTON_SAMPLE.height,
            fit: 'fill',
        })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

    const channels = info.channels || 3
    const pixelCount = info.width * info.height
    let buttonLikePixels = 0
    let darkPixels = 0

    for (let index = 0; index < data.length; index += channels) {
        const red = data[index]
        const green = data[index + 1]
        const blue = data[index + 2]
        const max = Math.max(red, green, blue)
        const min = Math.min(red, green, blue)
        const spread = max - min

        const grayButtonPixel = max >= 65 && max <= 190 && spread <= 60
        const goldButtonPixel = red >= 100 && green >= 70 && green <= 190 && blue <= 135
        const cyanButtonPixel = green >= 105 && blue >= 105 && red <= 120
        const brightBorderPixel = max >= 145 && min >= 105 && spread <= 85

        if (grayButtonPixel || goldButtonPixel || cyanButtonPixel || brightBorderPixel) {
            buttonLikePixels++
        }

        if (max < 45) {
            darkPixels++
        }
    }

    const buttonLikeRatio = buttonLikePixels / pixelCount
    // Used rerolls in the newer layout are too dark for the color threshold.
    // Their straight top edge is still brighter than the button interior.
    let mutedButtonVisible = false
    if (layout.modern && buttonLikeRatio < AUGMENT_REROLL_BUTTON_MIN_RATIO) {
        const rowBrightness = Array.from({ length: info.height }, (_, row) => {
            let total = 0
            const left = Math.floor(info.width * 0.22)
            const right = Math.ceil(info.width * 0.78)
            for (let col = left; col < right; col++) {
                const offset = (row * info.width + col) * channels
                total += (data[offset] + data[offset + 1] + data[offset + 2]) / 3
            }
            return total / (right - left)
        })
        const topEdge = Math.max(...rowBrightness.slice(3, 15))
        const interior = rowBrightness.slice(17, 35)
        const interiorAverage = interior.reduce((sum, row) => sum + row, 0) / interior.length
        mutedButtonVisible = topEdge - interiorAverage >= AUGMENT_MUTED_REROLL_EDGE_MIN_CONTRAST
    }

    return {
        name: region.name,
        buttonLikeRatio,
        darkRatio: darkPixels / pixelCount,
        active: buttonLikeRatio >= AUGMENT_REROLL_BUTTON_MIN_RATIO || mutedButtonVisible,
    }
}

export async function detectAugmentRerollButtons(imageBuffer, imageWidth = null, imageHeight = null, layout = LEGACY_THREE_CARD_LAYOUT) {
    const metadata = isRawImageInput(imageBuffer)
        ? { width: imageBuffer.width, height: imageBuffer.height }
        : !imageWidth || !imageHeight
            ? await sharp(imageBuffer).metadata()
            : { width: imageWidth, height: imageHeight }
    const width = metadata.width
    const height = metadata.height

    if (!width || !height) {
        return {
            visible: false,
            activeSlots: [],
            samples: [],
        }
    }

    const samples = await Promise.all(
        createAugmentRerollButtonRegions(width, height, layout)
            .map(region => measureRerollButtonRegion(imageBuffer, region, width, height, layout))
    )
    const activeSlots = samples
        .map((sample, index) => sample.active ? index : null)
        .filter(index => index != null)
    const visible = activeSlots.length >= AUGMENT_REROLL_BUTTON_MIN_VISIBLE_SLOTS
    const reason = visible
        ? 'visible'
        : `active-slots-${activeSlots.length}-below-${AUGMENT_REROLL_BUTTON_MIN_VISIBLE_SLOTS}`

    logger.debug('OCR reroll button gate', {
        visible,
        activeSlots,
        requiredSlots: AUGMENT_REROLL_BUTTON_MIN_VISIBLE_SLOTS,
        reason,
        samples: samples.map(sample => ({
            name: sample.name,
            buttonLikeRatio: Number((sample.buttonLikeRatio * 100).toFixed(2)),
            darkRatio: Number((sample.darkRatio * 100).toFixed(1)),
            active: sample.active,
        })),
    })

    return {
        visible,
        activeSlots,
        requiredSlots: AUGMENT_REROLL_BUTTON_MIN_VISIBLE_SLOTS,
        reason,
        samples,
    }
}

function hasCompleteDetectedSlots(augments, slotCount) {
    return augments.length === slotCount && augments.every((augment, slot) => augment.detectedSlot === slot)
}

function logOcrQueueError(error) {
    logger.warn('OCR 队列任务失败:', error?.message || String(error))
}

function enqueueOcr(task) {
    const nextTask = ocrQueue.catch(logOcrQueueError).then(task)
    ocrQueue = nextTask.catch(logOcrQueueError)
    return nextTask
}

export const warmupImageAnalyzer = async () => {
    const startedAt = performance.now()

    try {
        const locale = await resolveGameOcrLocaleHint() || getDataLocale()
        const [, service] = await Promise.all([
            initAugmentDatabase(locale),
            locale === 'ko-KR' ? getKoreanRecognizer() : getPaddleOcrService(),
        ])
        if (!service) return false

        logger.info('Image analyzer warmup completed', {
            durationMs: Number((performance.now() - startedAt).toFixed(1)),
            ocrEngine: 'paddleocr',
        })
        return true
    } catch (error) {
        logger.warn('Image analyzer warmup failed:', error.message)
        return false
    }
}

/**
 * 从图像中提取海克斯名称（OCR）
 * 识别屏幕中央区域的文本内容
 *
 * @param {Buffer} imageBuffer - 图像缓冲区
 * @returns {Promise<{augments: Array, slotDiagnostics: Array}>} 识别的海克斯列表和位置诊断
 */
async function recognizeAugmentsFromImage(imageBuffer) {
    try {
        const rawImage = await decodeImageToRaw(imageBuffer)
        const { width, height } = rawImage
        const detectedLayout = detectAugmentCardLayout(rawImage)
        const layout = detectedLayout ?? LEGACY_THREE_CARD_LAYOUT
        const { slotCount } = layout

        logger.debug(`OCR augment recognition started: ${width}x${height}`)

        const observation = isRawImageInput(imageBuffer) && width <= 1920 && height <= 1080
            ? { width, height, layout, locale: currentGateLocale(),
                activityPixels: copyRegions(rawImage, createIndividualTitleRegions(width, height, layout)) }
            : null
        const previous = observation && previousSelection?.layout === layout &&
            previousSelection.width === width && previousSelection.height === height &&
            observation.locale === previousSelection.locale ? previousSelection : null
        const titleActivity = previous && sameRegions(observation.activityPixels, previous.activityPixels)
            ? previous.titleActivity : await getAugmentTitleActivity(rawImage, width, height, layout)
        const gate = {
            titleActivity,
            rerollButtons: null,
            ocrSkippedReason: null,
            // 仅 Mac 在悬停说明挡住标题时使用卡框作为浮窗保留信号。
            cardFramesVisible: process.platform === 'darwin' && !!detectedLayout,
        }

        if (!titleActivity.likely) {
            previousSelection = null
            logger.debug('OCR augment recognition skipped: no likely augment title card activity')
            return {
                slotCount,
                augments: [],
                slotDiagnostics: [],
                rerollButtons: null,
                gate: {
                    ...gate,
                    ocrSkippedReason: 'no-likely-title-activity',
                },
            }
        }

        if (observation) {
            observation.titleActivity = titleActivity
            observation.buttonPixels = copyRegions(rawImage, createAugmentRerollButtonRegions(width, height, layout))
        }
        const rerollButtons = previous && sameRegions(observation.buttonPixels, previous.buttonPixels)
            ? previous.rerollButtons : await detectAugmentRerollButtons(rawImage, width, height, layout)
        if (observation) observation.rerollButtons = rerollButtons
        gate.rerollButtons = rerollButtons
        if (!rerollButtons.visible) {
            previousSelection = null
            logger.debug('OCR augment recognition skipped: no visible augment reroll buttons')
            return {
                slotCount,
                augments: [],
                slotDiagnostics: [],
                rerollButtons,
                gate: {
                    ...gate,
                    ocrSkippedReason: 'no-visible-reroll-buttons',
                },
            }
        }

        const individualTitleGroup = {
            name: 'card-title-individual-group',
            type: 'individual-title-group',
            regions: createIndividualTitleRegions(width, height, layout),
            psm: 'SINGLE_LINE',
        }
        const {
            augments: result,
            slotDiagnostics,
            reusedTitles = 0,
            directTitles = 0,
        } = await readStackedTitleAugments(rawImage, individualTitleGroup, layout, observation, previous)
        gate.reusedTitles = reusedTitles
        gate.directTitles = directTitles

        if (result.length === 0) {
            logger.debug('OCR returned no text in ordered augment title slots')
            return { slotCount, augments: [], slotDiagnostics, rerollButtons, gate }
        }

        if (hasCompleteDetectedSlots(result, slotCount)) {
            logger.debug(`OCR augment recognition completed from ordered individual titles: ${slotCount} augments`)
        } else {
            const detectedSlots = result
                .filter(augment => Number.isInteger(augment?.detectedSlot))
                .map(augment => augment.detectedSlot)
            logger.debug('OCR augment recognition partial from ordered title slots', {
                detectedSlots,
                missingSlots: [...slotDiagnostics.keys()].filter(slot => !detectedSlots.includes(slot)),
                augmentIds: result.map(augment => augment.id),
                slotDiagnostics,
            })
        }

        return { slotCount, augments: result, slotDiagnostics, rerollButtons, gate }
    } catch (error) {
        logger.error('❌ OCR 识别失败:', error)
        return {
            slotCount: LEGACY_THREE_CARD_LAYOUT.slotCount,
            augments: [],
            slotDiagnostics: [],
            rerollButtons: null,
            gate: { ocrSkippedReason: 'ocr-error' },
        }
    }
}

/**
 * 计算两个字符串的编辑距离（Levenshtein距离）
 */
function editDistance(a, b) {
    const matrix = Array.from({ length: a.length + 1 }, (_, i) =>
        Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
    )
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            matrix[i][j] = a[i - 1] === b[j - 1]
                ? matrix[i - 1][j - 1]
                : 1 + Math.min(matrix[i - 1][j], matrix[i][j - 1], matrix[i - 1][j - 1])
        }
    }
    return matrix[a.length][b.length]
}

/**
 * 在文本中滑动窗口查找与目标名称最相似的子串
 * @returns {{ index: number, distance: number } | null} 匹配位置和编辑距离
 */
function fuzzyFind(text, name) {
    const nameLen = name.length
    const textLen = text.length

    if (nameLen === 0 || textLen < nameLen) {
        logger.debug(`   fuzzyFind: 文本太短 (${textLen} < ${nameLen})，无法匹配 "${name}"`)
        return null
    }

    // 先尝试精确匹配
    const exactIndex = text.indexOf(name)
    if (exactIndex !== -1) {
        logger.debug(`   fuzzyFind: ✨ 精确匹配成功 "${name}" @位置 ${exactIndex}`)
        return { index: exactIndex, distance: 0, matchLen: nameLen }
    }

    const aliases = OCR_NAME_ALIASES.get(name) || []
    for (const alias of aliases) {
        const normalizedAlias = normalizeOcrText(alias)
        const aliasIndex = text.indexOf(normalizedAlias)
        if (aliasIndex !== -1) {
            logger.debug(`   OCR别名匹配成功 "${name}" <= "${alias}" @位置 ${aliasIndex}`)
            return {
                index: aliasIndex,
                distance: 0,
                matchLen: normalizedAlias.length,
                alias,
            }
        }
    }

    // ⚠️ 名称太短（≤2字）不做模糊匹配，避免误匹配
    // 两字海克斯必须精确匹配（避免"大力"误匹配到"作寺"等）
    if (nameLen <= 2) {
        logger.debug(`   fuzzyFind: "${name}" (长度 ${nameLen} ≤2)，跳过模糊匹配`)
        return null
    }

    // 滑动窗口模糊匹配（仅对≥3字的海克斯）
    // 允许的最大编辑距离：3字允许1个错误，4字以上允许 floor(len/3) 个错误
    const maxDistance = nameLen === 3 ? 1 : Math.floor(nameLen / 3)
    let bestMatch = null

    // 只记录调试特定海克斯
    const shouldDebug = name.includes('有始') || name.includes('面包') || name.includes('关键')
    if (shouldDebug) {
        logger.debug(`   fuzzyFind: 🔍 开始模糊匹配 "${name}" (长度${nameLen}, 最大允许距离${maxDistance}), 文本长度${textLen}`)
    }

    for (let i = 0; i <= text.length - nameLen; i++) {
        const window = text.slice(i, i + nameLen)
        const dist = editDistance(window, name)

        if (dist <= maxDistance) {
            if (shouldDebug) {
                logger.debug(`   fuzzyFind: 💡 潜在匹配 "${name}" ≈ "${window}" @位置 ${i} (距离 ${dist})`)
            }
            if (!bestMatch || dist < bestMatch.distance) {
                bestMatch = { index: i, distance: dist, matchLen: nameLen }
            }
        }
    }

    if (bestMatch && shouldDebug) {
        logger.debug(`   fuzzyFind: ✅ 最终选择 "${name}" @位置 ${bestMatch.index} (距离 ${bestMatch.distance})`)
    } else if (shouldDebug) {
        // 显示几个最接近但不匹配的窗口
        const sampleWindows = []
        for (let i = 0; i <= Math.min(text.length - nameLen, 50) && sampleWindows.length < 3; i++) {
            const window = text.slice(i, i + nameLen)
            const dist = editDistance(window, name)
            if (dist <= maxDistance + 2) {
                sampleWindows.push(`"${window}"(d${dist})@${i}`)
            }
        }
        if (sampleWindows.length > 0) {
            logger.debug(`   fuzzyFind: ❌ "${name}" 未匹配，最接近的候选: ${sampleWindows.join(', ')}`)
        } else {
            logger.debug(`   fuzzyFind: ❌ "${name}" 未找到相近候选 (检查了 ${Math.min(text.length - nameLen + 1, 51)} 个窗口)`)
        }
    }

    return bestMatch
}

function getAugmentVersionPriority(augmentData) {
    const id = Number(augmentData.id) || 0
    return id >= 1000 ? id + 100000 : id
}

function getAugmentMatchEntries(database) {
    if (AUGMENT_MATCH_ENTRIES) {
        return AUGMENT_MATCH_ENTRIES
    }

    const entries = Object.values(database).flatMap(augmentData => {
        const names = Array.isArray(augmentData.ocrNames) && augmentData.ocrNames.length > 0
            ? augmentData.ocrNames
            : [{
                locale: DEFAULT_DATA_LOCALE,
                name: augmentData.name,
                normalizedName: normalizeOcrText(augmentData.name),
            }]

        return names.map(nameEntry => ({
            augmentData,
            locale: nameEntry.locale || DEFAULT_DATA_LOCALE,
            matchName: nameEntry.name || augmentData.name,
            normalizedName: nameEntry.normalizedName || normalizeOcrText(nameEntry.name || augmentData.name),
        }))
    })

    const sortedEntries = entries.sort((a, b) => {
        const aLen = a.normalizedName.length
        const bLen = b.normalizedName.length
        if (bLen !== aLen) {
            return bLen - aLen
        }
        return getAugmentVersionPriority(b.augmentData) - getAugmentVersionPriority(a.augmentData)
    })

    const scannedNames = new Set()
    AUGMENT_MATCH_ENTRIES = []

    for (const entry of sortedEntries) {
        const normalizedName = entry.normalizedName
        const matchName = entry.matchName

        if (!normalizedName || MATCH_BLACKLIST.has(matchName) || MATCH_BLACKLIST.has(normalizedName)) {
            continue
        }

        // 与 mergeAugmentBaseRecord / matchAugmentDatabase 一致，跨语言同名海克斯按韩语分域分别保留。
        const scannedKey = `${entry.augmentData.id}:${entry.locale === 'ko-KR' ? 'ko' : 'other'}:${normalizedName}`
        if (scannedNames.has(scannedKey)) {
            continue
        }

        scannedNames.add(scannedKey)
        AUGMENT_MATCH_ENTRIES.push({
            ...entry,
            normalizedName,
        })
    }

    logger.debug(`Augment match entries cached: ${AUGMENT_MATCH_ENTRIES.length}/${sortedEntries.length}`)
    return AUGMENT_MATCH_ENTRIES
}

function rangesOverlap(a, b) {
    return a.start < b.end && b.start < a.end
}

/**
 * 用低成本条件过滤匹配候选，避免对每个海克斯名称都跑滑动窗口编辑距离。
 */
export function prefilterAugmentMatchEntries(matchEntries, normalizedText) {
    const normalizedTextChars = new Set(normalizedText)

    return matchEntries.filter(entry => {
        const normalizedName = entry.normalizedName
        if (!normalizedName || normalizedName.length > normalizedText.length) {
            return false
        }
        if (normalizedText.includes(normalizedName)) {
            return true
        }
        if (normalizedName.length <= 2) {
            return false
        }
        for (const char of normalizedName) {
            if (normalizedTextChars.has(char)) {
                return true
            }
        }
        return false
    })
}

/**
 * 从识别的文本匹配海克斯数据库
 * @param {string} recognizedText - OCR识别的文本
 * @returns {Array} 匹配的海克斯列表
 */
export async function matchAugmentDatabase(recognizedText, frameLocale, tied = []) {
    if (!recognizedText || recognizedText.trim() === '') {
        logger.warn(`⚠️ matchAugmentDatabase: 输入文本为空或空白`)
        return []
    }

    const localeHint = frameLocale || await resolveGameOcrLocaleHint() || getDataLocale()
    // 确保当前游戏语言优先可用，其他语言不会阻塞本帧 OCR。
    const database = await initAugmentDatabase(localeHint)
    const databaseSize = Object.keys(database).length
    logger.debug(`Matching OCR text against augment database: size=${databaseSize}`)
    logger.debug(`📝 输入原文本长度: ${recognizedText.length} 字符`)

    // 去除所有空格用于模糊匹配（OCR可能识别出"台风 帽"而不是"台风帽"）
    const normalizedText = normalizeOcrText(recognizedText)
    logger.debug(`Normalized OCR text: "${normalizedText.substring(0, 100)}..." (${normalizedText.length} chars)`)

    const localePriority = buildOcrLocalePriority(localeHint)
    const matchEntries = getAugmentMatchEntries(database)
    logger.debug('[augment-ocr] OCR locale priority selected', {
        localeHint,
        localePriority,
        dataLocale: getDataLocale(),
        databaseSize,
        matchEntryCount: matchEntries.length,
    })
    logger.debug(`📊 海克斯匹配索引已就绪，最长名称: "${matchEntries[0]?.matchName || matchEntries[0]?.augmentData.name}" (${matchEntries[0]?.normalizedName.length} 字符), localePriority=${localePriority.join('>')}`)

    // A complete exact match outranks all substrings and fuzzy candidates.
    // Keep every exact namesake for locale, version and rarity resolution.
    const exactEntries = matchEntries.filter(entry => entry.normalizedName === normalizedText &&
        (localeHint === 'ko-KR') === (entry.locale === 'ko-KR'))
    const prefilteredEntries = exactEntries.length
        ? exactEntries : prefilterAugmentMatchEntries(matchEntries, normalizedText)

    // 收集所有候选匹配，再按重叠范围筛选，避免长名称被短名称拆分。
    const candidates = []
    let matchedCount = 0

    for (const { augmentData, locale, matchName, normalizedName } of prefilteredEntries) {
        if ((localeHint === 'ko-KR') !== (locale === 'ko-KR')) continue
        if (locale === 'ko-KR' && normalizedName !== normalizedText) {
            // Short titles and item upgrades share substrings with unrelated cards.
            if (normalizedName.length <= 2 || normalizedText.includes('업그레이드')
                || normalizedName.includes('업그레이드')) continue
        }

        // 使用模糊匹配查找
        const match = fuzzyFind(normalizedText, normalizedName)

        if (match) {
            matchedCount++
            const aliasText = match.alias ? `, OCR别名: ${match.alias}` : ''
            logger.debug(`Augment match [#${matchedCount}]: "${matchName}" (id: ${augmentData.id}, locale: ${locale}, index: ${match.index}, distance: ${match.distance}${aliasText})`)
            candidates.push({
                augmentData,
                matchName,
                matchLocale: locale,
                match,
                start: match.index,
                end: match.index + match.matchLen,
                matchLen: match.matchLen,
            })
        }
    }

    logger.debug(`Augment match stats: scanned=${prefilteredEntries.length}/${matchEntries.length}, matched=${matchedCount}`)

    // PaddleOCR 偶尔漏掉标题开头的「一」或识别为短横。只恢复完整别名，不放宽短文本的模糊匹配。
    if (!candidates.length && localeHint === 'zh-MY' && normalizedText === '曲红人') {
        const titles = matchEntries.filter(entry => entry.locale === localeHint && entry.normalizedName === '一曲红人')
        if (titles.length === 1) {
            return [toAugmentMatch({ ...titles[0], matchLocale: localeHint, match: { distance: 1 } })]
        }
    }

    candidates.sort((a, b) => {
        if (a.match.distance !== b.match.distance) {
            return a.match.distance - b.match.distance
        }
        if (a.matchLen !== b.matchLen) {
            return b.matchLen - a.matchLen
        }
        const localePriorityDiff =
            getLocalePriority(a.matchLocale, localePriority) - getLocalePriority(b.matchLocale, localePriority)
        if (localePriorityDiff !== 0) {
            return localePriorityDiff
        }
        const priorityDiff = getAugmentVersionPriority(b.augmentData) - getAugmentVersionPriority(a.augmentData)
        if (priorityDiff !== 0) {
            return priorityDiff
        }
        return a.start - b.start
    })

    const best = candidates[0]
    if (best?.matchLocale === 'zh-MY') {
        const homonyms = candidates.filter(candidate => candidate.matchLocale === best.matchLocale
            && candidate.matchName === best.matchName)
        if (homonyms.length > 1) {
            if (normalizeOcrText(best.matchName) === normalizedText) {
                tied.push(...homonyms.map(toAugmentMatch))
            }
            return []
        }
    }

    const selectedCandidates = []
    for (const candidate of candidates) {
        if (selectedCandidates.some(selected => rangesOverlap(candidate, selected))) {
            logger.debug(`⚠️ 跳过重叠候选: "${candidate.matchName}" @${candidate.start}-${candidate.end}`)
            continue
        }

        selectedCandidates.push(candidate)
    }

    // 按在原文中的位置排序，保持卡片从左到右/从上到下的识别顺序。
    selectedCandidates.sort((a, b) => a.start - b.start)
    logger.debug(`📊 筛选重叠候选后数量: ${selectedCandidates.length}`)
    selectedCandidates.forEach((c, i) => {
        logger.debug(`   [#${i + 1}] "${c.matchName}" (${c.matchLocale}) @位置 ${c.start}`)
    })

    // Limit text matches from a single title crop.
    const augments = selectedCandidates.slice(0, 3).map(toAugmentMatch)

    if (augments.length > 0) {
        logger.debug(`Matched ${augments.length} augments: ${augments.map(a => `"${a.name}" (id:${a.id})`).join(', ')}`)
    } else {
        logger.debug(`No augment matched from OCR text (candidates=${candidates.length})`)
    }

    return augments
}

function toAugmentMatch(candidate) {
    const name = candidate.matchName || candidate.augmentData.name
    return {
        id: candidate.augmentData.id,
        name,
        displayName: candidate.augmentData.name,
        matchName: name,
        matchLocale: candidate.matchLocale || DEFAULT_DATA_LOCALE,
        rarity: candidate.augmentData.rarity,
        confidence: candidate.match.distance === 0 ? 0.95 : 0.80,
    }
}

/**
 * 根据卡片数量计算置信度 - 更严格
 * @param {number} cardCount - 检测到的卡片数量
 * @param {boolean} isAugmentPhase - 是否识别为海克斯阶段
 * @returns {number} 0-1之间的置信度
 */
function calculateConfidence(cardCount, slotCount, isAugmentPhase) {
    // ✅ 只有完全通过所有验证的情况才给高置信度
    if (cardCount === slotCount && isAugmentPhase) {
        return 0.95  // 通过了所有验证
    }

    // ❌ 其他情况都不可信
    switch (cardCount) {
        case 3:
            return 0.5   // ✅ 降低：3张卡片但验证失败
        case 2:
            return 0.2   // 2张卡片，太少了
        case 1:
            return 0.05  // 仅1张卡片，基本无效
        default:
            return 0     // 未检测到任何卡片
    }
}

/**
 * 根据检测到的颜色生成海克斯建议
 * @param {Array} cardDetections - 卡片检测结果
 * @returns {Array} 推荐的海克斯
 */
function generateAugmentRecommendations(cardDetections) {
    // 基于检测到的颜色，返回该稀有度的常见海克斯
    const recommendedByRarity = {
        '金色': [
            { id: 'dragonsflair', name: '龙的光彩', rarity: 'gold', confidence: 0.7 },
            { id: 'timekeeper', name: '时间守护者', rarity: 'gold', confidence: 0.6 },
        ],
        '紫色': [
            { id: 'archangel', name: '大天使', rarity: 'purple', confidence: 0.7 },
            { id: 'morellonomicon', name: '莫雷洛秘典', rarity: 'purple', confidence: 0.6 },
        ],
        '蓝色': [
            { id: 'healthaura', name: '生命光环', rarity: 'blue', confidence: 0.7 },
            { id: 'attackspeed', name: '攻速', rarity: 'blue', confidence: 0.6 },
        ],
        '灰色': [
            { id: 'basic1', name: '基础强化', rarity: 'grey', confidence: 0.5 },
        ],
    }

    const augments = []
    const seenIds = new Set()

    // 根据检测的卡片颜色推荐海克斯
    for (const card of cardDetections) {
        const recommendations = recommendedByRarity[card.rarity] || []
        for (const rec of recommendations) {
            if (!seenIds.has(rec.id) && augments.length < 3) {
                augments.push(rec)
                seenIds.add(rec.id)
            }
        }
    }

    return augments
}

/**
 * 仅执行像素级海克斯选择界面门禁，不触发完整 OCR。
 * @param {Buffer|string} imageInput - 截图 Buffer 或图片路径
 */
export const analyzeScreenshotGate = async (imageInput) => {
    try {
        const startTime = performance.now()
        const { buffer: imageBuffer, sourceType, sourcePath } = resolveImageBuffer(imageInput)

        if (!imageBuffer || !Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
            return {
                success: false,
                error: '截图数据无效',
            }
        }

        // Renew a warmed LCU hint during idle sampling, before a new hand
        // would have to wait for the locale request. Never start discovery in fixtures.
        if (gameOcrLocaleHintExpiresAt && Date.now() + 5000 >= gameOcrLocaleHintExpiresAt &&
            !gameOcrLocaleHintPromise && !process.env.ARAMGG_OCR_LOCALE) {
            void resolveGameOcrLocaleHint(5000)
        }
        const rawImage = await decodeImageToRaw(sourceType === 'rgba' ? imageInput : imageBuffer)
        const { width, height } = rawImage
        const detectedLayout = detectAugmentCardLayout(rawImage)
        const layout = detectedLayout ?? LEGACY_THREE_CARD_LAYOUT
        const rerollButtons = await detectAugmentRerollButtons(rawImage, width, height, layout)
        // Both Tencent and OCR require visible buttons. Most gameplay frames
        // can stop here without resampling every title.
        const titleActivity = rerollButtons.visible
            ? await getAugmentTitleActivity(rawImage, width, height, layout) : null
        // 小图单个标题只算弱候选。快速升级还需要实际卡框、多处标题和重投按钮。
        const likely = !!titleActivity && (titleActivity.strongTitleRegions >= 1 || titleActivity.weakCardRegions >= 1)

        return {
            success: true,
            slotCount: layout.slotCount,
            likely,
            confirmedLayout: !!detectedLayout && titleActivity?.likely === true,
            rerollVisible: rerollButtons.visible,
            strongTitleRegions: titleActivity?.strongTitleRegions ?? null,
            weakCardRegions: titleActivity?.weakCardRegions ?? null,
            titleActivity,
            rerollButtons,
            sourceType,
            sourcePath,
            durationMs: parseFloat((performance.now() - startTime).toFixed(2)),
        }
    } catch (error) {
        logger.error('Augment selection gate analysis failed:', error)
        return {
            success: false,
            error: error.message,
        }
    }
}

/**
 * 分析截图图像
 * @param {Buffer|string} imageInput - 截图 Buffer 或图片路径
 * @returns {Promise<Object>} 分析结果
 */
export const analyzeScreenshot = async (imageInput) => {
    try {
        const startTime = performance.now()
        const { buffer: imageBuffer, sourceType, sourcePath } = resolveImageBuffer(imageInput)

        // 验证图片数据有效性
        if (!imageBuffer || !Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
            return {
                success: false,
                error: '截图数据无效',
            }
        }

        const timestamp = Date.now()
        logger.debug(`Screenshot analysis started: source=${sourceType}${sourcePath ? `, path=${sourcePath}` : ''}, buffer=${(imageBuffer.length / 1024).toFixed(1)}KB`)

        // 【新方案】使用OCR识别海克斯名称
        const recognition = await recognizeAugmentsFromImage(sourceType === 'rgba' ? imageInput : imageBuffer)
        const { slotCount, augments: recognizedAugments } = recognition
        const slotDiagnostics = recognition.slotDiagnostics || []
        const rerollButtons = recognition.rerollButtons || null
        const augmentGate = recognition.gate || null

        logger.debug(`OCR augment result count: ${recognizedAugments.length}`)

        // 判断是否为海克斯选择界面
        const isAugmentPhase = hasCompleteDetectedSlots(recognizedAugments, slotCount)
        const confidence = calculateConfidence(recognizedAugments.length, slotCount, isAugmentPhase)

        // 整合结果
        const analysisResult = {
            success: true,
            timestamp,
            analysis: {
                augments: recognizedAugments,         // OCR识别到的海克斯
                slotCount,                            // 界面上的槽位数（不受漏读影响）
                cardCount: recognizedAugments.length, // 识别到的海克斯数量
                cardColors: [],                       // 不再使用颜色检测
                confidence: confidence,                // 简化的置信度（0 或 0.95）
                isAugmentPhase: isAugmentPhase,        // 是否处于海克斯选择阶段
                cardPositions: [],                     // 不再使用卡片位置
                detectionMethod: 'ocr-based',          // 新方案标记
                slotDiagnostics,
                rerollButtons,
                augmentGate,
            },
            metadata: {
                bufferSize: imageBuffer.length,
                sourceType,
                sourcePath,
                format: sourceType === 'rgba' ? 'rgba' : 'png',
                detectionMethod: 'ocr',
                rerollButtons,
                augmentGate,
                analysisDurationMs: parseFloat((performance.now() - startTime).toFixed(2)),
            },
        }

        logger.debug(`Screenshot analysis completed: augments=${recognizedAugments.length}, duration=${analysisResult.metadata.analysisDurationMs}ms`)
        return analysisResult
    } catch (error) {
        logger.error('❌ 截图分析失败:', error)
        return {
            success: false,
            error: error.message,
        }
    }
}

/**
 * 从分析结果中提取海克斯信息
 * @param {Object} analysisResult - 分析结果
 * @returns {Array} 海克斯信息数组
 */
export const extractAugments = (analysisResult) => {
    if (!analysisResult.success || !analysisResult.analysis) {
        return []
    }
    return analysisResult.analysis.augments || []
}

/**
 * 检查是否处于海克斯选择阶段
 * @param {Object} analysisResult - 分析结果
 * @returns {boolean}
 */
export const isAugmentPhase = (analysisResult) => {
    if (!analysisResult.success || !analysisResult.analysis) {
        return false
    }
    return analysisResult.analysis.isAugmentPhase || false
}

/**
 * 获取识别置信度
 * @param {Object} analysisResult - 分析结果
 * @returns {number} 0-1之间的置信度
 */
export const getConfidence = (analysisResult) => {
    if (!analysisResult.success || !analysisResult.analysis) {
        return 0
    }
    return analysisResult.analysis.confidence || 0
}

export const shutdownImageAnalyzer = async () => {
    await ocrQueue
    previousSelection = null
    await Promise.all([resetPaddleOcrService(), resetKoreanRecognizer()])
    koreanRetryAfter = 0
    cachedGameOcrLocaleHint = null
    gameOcrLocaleHintExpiresAt = 0
    AUGMENT_DATABASE = null
    AUGMENT_MATCH_ENTRIES = null
    loadedAugmentLocales.clear()
    augmentLocaleLoadPromises.clear()
    augmentLocaleRetryAfter.clear()
}

export default {
    analyzeScreenshot,
    analyzeScreenshotGate,
    extractAugments,
    isAugmentPhase,
    getConfidence,
    warmupImageAnalyzer,
    shutdownImageAnalyzer,
}
