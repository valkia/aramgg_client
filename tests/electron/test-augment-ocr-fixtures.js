import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const fixturesDir = path.resolve(__dirname, '../fixtures/augment-ocr')
const manifestPath = path.join(fixturesDir, 'manifest.json')
const originalCwd = process.cwd()
const originalHome = process.env.HOME
const originalUserProfile = process.env.USERPROFILE
const originalOcrLocale = process.env.ARAMGG_OCR_LOCALE
let testRoot = null
let shutdownImageAnalyzer = null
const koreanSamples = [
    { file: 'pbe-three-cards.jpg', expectedIds: [1097, 3134, 1170], expectedNames: ['사악한 정신', '고독한 전사', '조준경 부착'] },
    { file: 'pbe-four-cards.jpg', expectedIds: [1319, 1056, 1181, 2009], expectedNames: ['불사르기 업그레이드', '정신 변환', '강타자', '광신자'] },
]

async function writeJson(filePath, payload) {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, JSON.stringify(payload), 'utf8')
}

async function seedFixtureData(manifest) {
    const dataRoot = path.join(testRoot, '.aramgg_client', 'data')
    const dataVersion = 'ocr-fixtures-v1'
    const augments = [...new Map(
        manifest.flatMap(sample => sample.expectedIds.map((id, index) => [
            Number(id),
            {
                id: Number(id),
                name: sample.expectedNames[index],
                rarity: 'kGold',
                iconPath: '',
            },
        ]))
    ).values()]

    for (const locale of ['zh-CN', 'en-US', 'zh-TW', 'zh-MY', 'ko-KR']) {
        const pointerName = locale === 'zh-CN' ? 'current.json' : `current.${locale}.json`
        const versionDir = locale === 'zh-CN'
            ? path.join(dataRoot, 'versions', dataVersion)
            : path.join(dataRoot, 'versions', locale, dataVersion)

        await writeJson(path.join(dataRoot, pointerName), {
            schemaVersion: 3,
            locale,
            dataVersion,
        })
        await writeJson(path.join(versionDir, 'manifest.json'), {
            locale,
            dataVersion,
            files: [{ path: 'augments.json' }],
        })
        const koreanAugments = koreanSamples.flatMap(sample => sample.expectedIds.map((id, index) => ({
            id, name: sample.expectedNames[index], rarity: 'kGold', iconPath: '',
        })))
        koreanAugments.push({ id: 1318, name: '존야 업그레이드', rarity: 'kGold', iconPath: '' })
        await writeJson(path.join(versionDir, 'augments.json'), {
            augments: locale === 'ko-KR' ? koreanAugments : augments,
        })
    }
}

function idsOf(augments = []) {
    return augments.map(augment => Number(augment.id))
}

function namesOf(augments = []) {
    return augments.map(augment => String(augment.name))
}

function enginesOf(slotDiagnostics = []) {
    return [...new Set(slotDiagnostics.map(diagnostic => diagnostic.ocrEngine).filter(Boolean))]
}

async function assertFixtureResult(analyzeScreenshot, input, sample, variant) {
    const result = await analyzeScreenshot(input)

    assert.equal(result.success, true, `${sample.file} (${variant}): analysis should succeed`)
    assert.equal(result.analysis.slotCount, sample.expectedSlotCount ?? 3, `${sample.file} (${variant}): layout size`)
    assert.equal(result.analysis.isAugmentPhase, sample.expectedCardCount === (sample.expectedSlotCount ?? 3),
        `${sample.file} (${variant}): recognition should only be complete when all slots match`)
    assert.equal(
        result.analysis.cardCount,
        sample.expectedCardCount,
        `${sample.file} (${variant}): card count mismatch ${JSON.stringify(result.analysis.slotDiagnostics)}`
    )
    assert.deepEqual(
        idsOf(result.analysis.augments),
        sample.expectedIds,
        `${sample.file} (${variant}): augment ids should remain stable`
    )
    assert.deepEqual(
        namesOf(result.analysis.augments),
        sample.expectedNames,
        `${sample.file} (${variant}): augment names should remain stable`
    )
    if (sample.expectedDetectedSlots || result.analysis.isAugmentPhase) {
        assert.deepEqual(result.analysis.augments.map(augment => augment.detectedSlot),
            sample.expectedDetectedSlots ?? sample.expectedIds.map((_, slot) => slot), `${sample.file} (${variant}): slot order`)
    }

    const engines = enginesOf(result.analysis.slotDiagnostics)
    if (variant === 'source' || engines.length > 0) {
        assert.deepEqual(engines, ['paddleocr'], `${sample.file} (${variant}): OCR engine should be PaddleOCR only`)
    }

    console.log(JSON.stringify({
        file: sample.file,
        variant,
        cardCount: result.analysis.cardCount,
        ids: idsOf(result.analysis.augments),
        names: namesOf(result.analysis.augments),
        durationMs: result.metadata.analysisDurationMs,
    }))
    return result.analysis
}

async function rgbaFrame(input, width, height) {
    const buffer = await sharp(input).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer()
    return { buffer, width, height, channels: 4 }
}

async function assertGateResult(analyzeScreenshotGate, input, sample, variant) {
    const result = await analyzeScreenshotGate(input)

    assert.equal(result.success, true, `${sample.file} (${variant}): gate analysis should succeed`)
    assert.equal(result.slotCount, sample.expectedSlotCount ?? 3, `${sample.file} (${variant}): gate layout size`)
    assert.equal(result.confirmedLayout, sample.expectedCardCount >= 3,
        `${sample.file} (${variant}): unexpected single-frame escalation`)
    if (sample.expectedCardCount === 0) {
        if (sample.file === 'no-match-title-activity.png') {
            assert.equal(result.rerollVisible, false)
            assert.equal(result.likely, false)
            assert.equal(result.titleActivity, null, 'skip title resampling when reroll buttons are absent')
        }
        return
    }
    assert.equal(
        result.likely,
        true,
        `${sample.file} (${variant}): title activity gate should pass for a card frame`
    )
    assert.equal(
        result.rerollVisible,
        true,
        `${sample.file} (${variant}): reroll button gate should pass for a card frame`
    )

    console.log(JSON.stringify({
        file: sample.file,
        variant,
        likely: result.likely,
        rerollVisible: result.rerollVisible,
        durationMs: result.durationMs,
    }))
}

// Compare the same warmed recognizer on different hands, rerolls and steady
// selections. Capture, fixture construction and renderer time are excluded.
async function benchmarkTitleAnalysis(analyzer, manifest) {
    const frames = await Promise.all([3, 4].map(async count => {
        const sample = manifest.find(entry => entry.file.startsWith(count === 3 ? 'pbe-three' : 'pbe-four'))
        return {
            frame: await rgbaFrame(path.join(fixturesDir, sample.file), 1024, 576),
            ids: sample.expectedIds,
        }
    }))
    const [three, four] = frames
    const reroll = {
        frame: { ...four.frame, buffer: Buffer.from(four.frame.buffer) },
        ids: [three.ids[1], ...four.ids.slice(1)],
    }
    // Replace only the first title of the four-card hand.
    for (let y = 216; y < 246; y++) {
        const left = (y * 1024 + 426) * 4
        three.frame.buffer.copy(reroll.frame.buffer, (y * 1024 + 119) * 4, left, left + 172 * 4)
    }
    await analyzer.warmupImageAnalyzer()
    for (const [scenario, sequence, reused] of [
        ['new-hand', [three, four], 0],
        ['one-reroll', [reroll, four], 3],
        ['unchanged-titles', [four], 4],
    ]) {
        const samples = []
        for (let i = 0; i < 22; i++) {
            const { frame, ids } = sequence[i % sequence.length]
            const input = { ...frame, buffer: Buffer.from(frame.buffer) }
            input.buffer[0] = i // background changes on every frame
            const start = performance.now()
            const result = await analyzer.analyzeScreenshot(input)
            const elapsed = performance.now() - start
            assert.deepEqual(idsOf(result.analysis.augments), ids, scenario)
            assert.equal(result.analysis.augmentGate.reusedTitles, reused, scenario)
            if (i >= 2) samples.push(elapsed)
        }
        samples.sort((a, b) => a - b)
        console.log('OCR benchmark', JSON.stringify({
            scenario, frames: samples.length, medianMs: +((samples[9] + samples[10]) / 2).toFixed(3),
            p95Ms: +samples[18].toFixed(3),
        }))
    }
}

async function main() {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    testRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aramgg-augment-ocr-'))
    process.env.HOME = testRoot
    process.env.USERPROFILE = testRoot
    process.env.ARAMGG_OCR_LOCALE = 'zh-CN'
    process.chdir(testRoot)
    await seedFixtureData(manifest)

    const imageAnalyzer = await import('../../src/main/image-analyzer.ts')
    const analyzeScreenshot = imageAnalyzer.analyzeScreenshot
    const analyzeScreenshotGate = imageAnalyzer.analyzeScreenshotGate
    shutdownImageAnalyzer = imageAnalyzer.shutdownImageAnalyzer

    if (process.env.ARAMGG_OCR_BENCHMARK === '1') {
        await benchmarkTitleAnalysis(imageAnalyzer, manifest)
        return
    }

    // Pre-rendered Korean titles keep this test independent of installed system fonts.
    process.env.ARAMGG_OCR_LOCALE = 'ko_KR'
    for (const sample of koreanSamples) {
        const count = sample.expectedIds.length
        const expected = { ...sample, expectedSlotCount: count, expectedCardCount: count }
        const frame = await sharp(path.join(fixturesDir, sample.file)).resize(1920, 1080, { fit: 'fill' })
            .composite([{ input: path.join(fixturesDir, `ko-${count}-titles.png`), top: 405, left: 0 }])
            .png().toBuffer()
        await assertFixtureResult(analyzeScreenshot, frame, expected, 'ko-1080p')
        const dimmedTitles = await sharp(frame).extract({ top: 405, left: 0, width: 1920, height: 56 })
            .modulate({ brightness: 0.72 }).png().toBuffer()
        const dimmedFrame = await sharp(frame).composite([{ input: dimmedTitles, top: 405, left: 0 }]).png().toBuffer()
        const dimmed = await sharp(dimmedFrame).resize(640, 360).png().toBuffer()
        await assertGateResult(analyzeScreenshotGate, dimmed, expected, 'ko-dimmed-640x360')
        await assertGateResult(analyzeScreenshotGate, await rgbaFrame(dimmedFrame, 640, 360), expected, 'ko-dimmed-rgba')
        const raw = await rgbaFrame(frame, 1024, 576)
        await assertFixtureResult(analyzeScreenshot, raw, expected, 'ko-rgba')
        await assertFixtureResult(analyzeScreenshot, await sharp(frame).resize(1024, 576).png().toBuffer(), expected, 'ko-1024x576')
        const covered = await sharp(frame).composite([{
            input: { create: { width: 312, height: 56, channels: 3, background: '#04151b' } },
            top: 405, left: count === 4 ? 612 : 804,
        }]).png().toBuffer()
        const missing = {
            ...expected, expectedCardCount: count - 1,
            expectedIds: sample.expectedIds.filter((_, i) => i !== 1),
            expectedNames: sample.expectedNames.filter((_, i) => i !== 1),
            expectedDetectedSlots: count === 4 ? [0, 2, 3] : [0, 2],
        }
        await assertFixtureResult(analyzeScreenshot, covered, missing, 'ko-covered')
        const hidden = await assertFixtureResult(analyzeScreenshot, await rgbaFrame(covered, 1024, 576), missing, 'ko-covered-rgba')
        assert.equal(hidden.augmentGate.reusedTitles, count - 1)
        const restored = await assertFixtureResult(analyzeScreenshot, raw, expected, 'ko-restored')
        assert.equal(restored.augmentGate.reusedTitles, count - 1)
    }
    assert.deepEqual(await imageAnalyzer.matchAugmentDatabase('존어 업그레이드'), [])
    assert.deepEqual(idsOf(await imageAnalyzer.matchAugmentDatabase('존야업그레이드')), [1318])
    process.env.ARAMGG_OCR_LOCALE = 'zh-CN'
    assert.deepEqual(await imageAnalyzer.matchAugmentDatabase('존야 업그레이드'), [])

    for (const sample of manifest) {
        const imagePath = path.join(fixturesDir, sample.file)
        await assertFixtureResult(analyzeScreenshot, imagePath, sample, 'source')
        const gateBuffer = await sharp(imagePath)
            .resize(640, 360, { fit: 'fill' })
            .png()
            .toBuffer()
        await assertGateResult(analyzeScreenshotGate, gateBuffer, sample, '640x360')
        await assertGateResult(analyzeScreenshotGate, await rgbaFrame(imagePath, 640, 360), sample, 'rgba-gate')
        const raw = await rgbaFrame(imagePath, 1024, 576)
        const full = await assertFixtureResult(analyzeScreenshot, raw, sample, 'rgba-full')
        if (sample.file.startsWith('pbe-')) {
            assert.equal(full.augmentGate.directTitles, sample.expectedCardCount, 'confident modern titles')
            raw.buffer[0] ^= 0xff
            const repeat = await assertFixtureResult(analyzeScreenshot, raw, sample, 'background-changed')
            assert.equal(repeat.augmentGate.reusedTitles, sample.expectedCardCount)
            assert.deepEqual(repeat.slotDiagnostics, full.slotDiagnostics)
            process.env.ARAMGG_OCR_LOCALE = 'zh-TW'
            const changed = await analyzeScreenshot(raw)
            assert.equal(changed.analysis.augmentGate.reusedTitles, 0, 'do not reuse across locale changes')
            process.env.ARAMGG_OCR_LOCALE = 'zh-CN'
            await assertFixtureResult(analyzeScreenshot, raw, sample, 'locale-restored')
        }
        const automaticCaptureBuffer = await sharp(imagePath)
            .resize(1024, 576, { fit: 'fill' })
            .png()
            .toBuffer()
        await assertFixtureResult(analyzeScreenshot, automaticCaptureBuffer, sample, '1024x576')

        if (sample.expectedSlotCount === 4) {
            const missingSecondCard = {
                ...sample,
                expectedCardCount: 3,
                expectedIds: [sample.expectedIds[0], ...sample.expectedIds.slice(2)],
                expectedNames: [sample.expectedNames[0], ...sample.expectedNames.slice(2)],
                expectedDetectedSlots: [0, 2, 3],
            }
            // Cover only the second card title, leaving the four frames and reroll controls visible.
            const blockedTitle = await sharp(imagePath).composite([{
                input: { create: { width: 110, height: 25, channels: 3, background: '#091114' } },
                left: 268, top: 168,
            }]).png().toBuffer()
            await assertFixtureResult(analyzeScreenshot, blockedTitle, missingSecondCard, 'covered-title')
            const blockedRaw = await rgbaFrame(blockedTitle, 1024, 576)
            const partial = await assertFixtureResult(analyzeScreenshot, blockedRaw, missingSecondCard, 'covered-title-rgba')
            assert.equal(partial.augmentGate.directTitles, 0, 'obscured row uses original ordered detection')
            const restored = await assertFixtureResult(analyzeScreenshot, raw, sample, 'uncovered-title-rgba')
            assert.equal(restored.augmentGate.reusedTitles, 3)
            assert.equal(restored.augmentGate.directTitles, 1)
            const buttonsGone = { ...raw, buffer: Buffer.from(raw.buffer) }
            buttonsGone.buffer.fill(0, 395 * 1024 * 4, 436 * 1024 * 4)
            const closed = await analyzeScreenshot(buttonsGone)
            assert.equal(closed.analysis.cardCount, 0)
            assert.equal(closed.analysis.augmentGate.ocrSkippedReason, 'no-visible-reroll-buttons')

            // A tooltip or animation can obscure a whole frame as well as its title.
            const blockedCard = await sharp(imagePath).composite([{
                input: { create: { width: 150, height: 270, channels: 3, background: '#091114' } },
                left: 251, top: 68,
            }]).png().toBuffer()
            await assertGateResult(analyzeScreenshotGate, await sharp(blockedCard).resize(640, 360).png().toBuffer(), sample, 'covered-card')
            await assertFixtureResult(analyzeScreenshot, blockedCard, missingSecondCard, 'covered-card')

            // Center the same cards at the tighter spacing of the regular client frames.
            const compact = await sharp(imagePath).resize(758, 450, { fit: 'fill' })
                .extend({ left: 29, right: 29, top: 0, bottom: 0, background: '#101820' }).png().toBuffer()
            await assertGateResult(analyzeScreenshotGate, await sharp(compact).resize(640, 360).png().toBuffer(), sample, 'compact')
            await assertFixtureResult(analyzeScreenshot, await sharp(compact).resize(1024, 576).png().toBuffer(), sample, 'compact')
        }
    }
}

main()
    .catch(error => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(async () => {
        if (shutdownImageAnalyzer) {
            await shutdownImageAnalyzer()
        }
        process.chdir(originalCwd)
        if (originalHome == null) {
            delete process.env.HOME
        } else {
            process.env.HOME = originalHome
        }
        if (originalUserProfile == null) {
            delete process.env.USERPROFILE
        } else {
            process.env.USERPROFILE = originalUserProfile
        }
        if (originalOcrLocale == null) {
            delete process.env.ARAMGG_OCR_LOCALE
        } else {
            process.env.ARAMGG_OCR_LOCALE = originalOcrLocale
        }
        if (testRoot) {
            await fs.rm(testRoot, { recursive: true, force: true })
        }
    })
