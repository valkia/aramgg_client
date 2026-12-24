import sharp from 'sharp'
import type { InferenceSession } from 'onnxruntime-node'

type TitleRow = { top: number, bottom: number }
interface TitleStack {
    width: number
    height: number
    channels: 4
    buffer: Buffer
    rowBounds: TitleRow[]
}

// Titles are centered, light text on dark cards. Ignore the decorative frame
// and trim each known row independently so an empty slot cannot shift the next.
function locateTitle({ buffer, width, channels }: TitleStack, row: TitleRow) {
    const height = row.bottom - row.top
    const xMargin = Math.floor(width * 0.045)
    const yMargin = Math.floor(height * 0.15)
    let left = width, right = -1, top = row.bottom, bottom = -1, count = 0
    for (let y = row.top + yMargin; y < row.bottom - yMargin; y++) {
        for (let x = xMargin; x < width - xMargin; x++) {
            const pixel = (y * width + x) * channels
            if (buffer[pixel] < 155 || buffer[pixel + 1] < 155) continue
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = y
            count++
        }
    }
    if (count < 12 || bottom - top < height * 0.1) return null

    const padding = Math.round((bottom - top + 1) * 0.22)
    left = Math.max(0, left - padding)
    top = Math.max(row.top, top - padding)
    return {
        left, top,
        width: Math.min(width, right + 1 + padding) - left,
        height: Math.min(row.bottom, bottom + 1 + padding) - top,
    }
}

function decodeTitle(scores: Float32Array, characters: string[]) {
    let previous = 0
    let text = ''
    let count = 0
    let score = 0
    for (let offset = 0; offset < scores.length; offset += characters.length) {
        let index = 0
        for (let i = 1; i < characters.length; i++) {
            if (scores[offset + i] > scores[offset + index]) index = i
        }
        // CTC blank separates adjacent identical syllables.
        if (index !== 0 && index !== previous) {
            text += characters[index]
            score += scores[offset + index]
            count++
        }
        previous = index
    }
    return { text: text.trim(), confidence: count ? score / count : 0 }
}

// Both bundled PP-OCRv5 recognition models append a space after the dictionary.
// The caller owns the session, which may be shared with the detector pipeline.
export function createTitleReader(ort: typeof import('onnxruntime-node'), session: InferenceSession, dictionary: string[]) {
    const characters = [...dictionary, ' ']

    async function readRow(stack: TitleStack, row: TitleRow) {
        const box = locateTitle(stack, row)
        if (!box) return { text: '', confidence: 0 }
        const height = 48
        const width = Math.max(8, Math.min(960, Math.round(height * box.width / box.height)))
        const rgb = await sharp(stack.buffer, {
            raw: { width: stack.width, height: stack.height, channels: stack.channels },
        }).extract(box).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer()
        const size = width * height
        const bgr = new Float32Array(size * 3)
        for (let i = 0; i < size; i++) {
            bgr[i] = rgb[3 * i + 2] / 127.5 - 1
            bgr[size + i] = rgb[3 * i + 1] / 127.5 - 1
            bgr[2 * size + i] = rgb[3 * i] / 127.5 - 1
        }
        const input = new ort.Tensor('float32', bgr, [1, 3, height, width])
        const result = await session.run({ [session.inputNames[0]]: input })
        const output = result[session.outputNames[0]]
        if (!(output.data instanceof Float32Array) || output.dims[2] !== characters.length) {
            throw new Error(`Unexpected PP-OCRv5 output ${output.dims.join('x')} for dictionary size ${characters.length}`)
        }
        return decodeTitle(output.data, characters)
    }

    return readRow
}

export async function createKoreanTitleRecognizer(modelPath: string, dictionary: string[]) {
    const ort = await import('onnxruntime-node')
    const session = await ort.InferenceSession.create(modelPath, { intraOpNumThreads: 2, logSeverityLevel: 3 })
    const readRow = createTitleReader(ort, session, dictionary)
    return {
        async recognize(stack: TitleStack) {
            const texts: string[] = []
            for (const row of stack.rowBounds) texts.push((await readRow(stack, row)).text)
            return texts
        },
        destroy: () => session.release(),
    }
}
