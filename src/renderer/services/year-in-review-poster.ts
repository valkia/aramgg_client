import type { ReviewContent, ReviewImages } from './year-in-review.ts'
import type { PostGameContent } from './post-game-poster.ts'

type PosterContent = ReviewContent | PostGameContent

export const POSTER_WIDTH = 1000
export const POSTER_HEIGHT = 1360

// A canvas won't repaint itself when a web font finishes loading.
export function loadPosterFonts() {
  return Promise.allSettled([
    document.fonts.load('32px "Review Anton"'),
    document.fonts.load('32px "Review Digits"', '0123456789:./%'),
  ])
}

const white = '#f3f4f6'
const margin = 46
const inner = POSTER_WIDTH - margin * 2
const top = 62
const footer = 1286

const colors = {
  base: '#01031c', deep: '#070f55', beam: '#1338ff', rim: '#8ebcff',
  paper: '#e4e6ee', ink: '#00188f', label: '#b9c4db', value: '#ffffff',
  win: '#4971ff', loss: '#222d55',
}

function posterTools(ctx: CanvasRenderingContext2D) {
  const rect = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }

  const ramp = (x: number, y: number, x2: number, y2: number, ...stops: string[]) => {
    const gradient = ctx.createLinearGradient(x, y, x2, y2)
    stops.forEach((color, i) => gradient.addColorStop(i / (stops.length - 1), color))
    return gradient
  }

  const font = (value: string, size: number, weight: number) => {
    const digits = /\d/.test(value) ? '"Review Digits", ' : ''
    const family = weight === 400 ? '"Review Anton", Impact, sans-serif'
      : 'Arial, "PingFang SC", "Microsoft YaHei", "Malgun Gothic", sans-serif'
    return weight + ' ' + size + 'px ' + digits + family
  }

  const metrics = (value: string, size: number, weight = 700) => {
    ctx.font = font(value, size, weight)
    return ctx.measureText(value)
  }
  const measure = (value: string, size: number, weight = 700) => metrics(value, size, weight).width

  const text = (value: string, x: number, y: number, size: number, color = white, width = inner,
    weight = 700, align: CanvasTextAlign = 'left') => {
    if (!value || width <= 0) return
    ctx.font = font(value, size, weight)
    ctx.textAlign = align
    ctx.fillStyle = color
    // Some system CJK fonts stop at semibold. Build the same heavy headline on both platforms.
    if (weight === 900) {
      ctx.lineJoin = 'round'
      ctx.strokeStyle = color
      ctx.lineWidth = size * .038
      ctx.strokeText(value, x, y, width)
    }
    ctx.fillText(value, x, y, width)
  }

  const rule = (y: number) => rect(colors.paper + '66', margin, y, inner, 2)
  return { ctx, rect, ramp, text, measure, metrics, rule }
}

type Tools = ReturnType<typeof posterTools>

function masthead({ rect, text, measure }: Tools, card: PosterContent, label: string) {
  rect(colors.paper, 0, 0, POSTER_WIDTH, top)
  const overview = card.kind === 'overview' || card.kind === 'extras'
  const event = overview ? card.mode : card.heading
  text(event, margin, 44, 34, colors.ink, 730, 700)
  text(card.page, 954, 46, 36, colors.ink, 148, 400, 'right')
  if (overview) return

  const titleWidth = Math.min(405, measure(card.category, 96, 900) * .83)
  text(card.category, margin - 3, 173, 96, white, titleWidth, 900)
  const available = inner - titleWidth - 36
  const split = label.indexOf('  ·  ')
  if (split > 0 && measure(label, 38) > available * 1.25) {
    text(label.slice(0, split), 954, 124, 35, colors.paper, available, 700, 'right')
    text(label.slice(split + 5), 954, 174, 39, white, available, 700, 'right')
  } else {
    text(label, 954, 164, 45, white, available, 700, 'right')
  }
}

function signature({ rect, text, ramp }: Tools) {
  const { ink, beam } = colors
  rect(ramp(0, 0, POSTER_WIDTH, 0, ink, beam, '#504cff', beam, ink), 0, footer, POSTER_WIDTH, POSTER_HEIGHT - footer)
  text('ARAMGG', margin, 1342, 43, white, 315, 400)
  text('aramgg.com', 954, 1336, 36, white, 406, 700, 'right')
}

// Frame the splash in light. Keep the lower half dark for the score and the caption.
function arena({ ctx, rect, ramp }: Tools, bottom: number) {
  const { base, deep, beam, rim } = colors
  const horizon = bottom - 178
  rect(ramp(0, top, 0, horizon, base, deep, beam), 0, top, 1000, horizon - top)
  rect(ramp(0, horizon, 0, bottom, deep, base, beam), 0, horizon, 1000, footer - horizon)
  ctx.save()
  ctx.translate(0, bottom)
  const stageEdge = new Path2D('M-5 52 Q500 -16 1005 52')
  const floor = new Path2D(stageEdge)
  floor.lineTo(1005, footer - bottom)
  floor.lineTo(-5, footer - bottom)
  ctx.fillStyle = ramp(0, 0, 0, 290, deep, base)
  ctx.fill(floor)
  ctx.shadowColor = rim
  ctx.shadowBlur = 22
  ctx.strokeStyle = ramp(0, 0, 1000, 0, beam, rim, white, rim, beam)
  ctx.lineWidth = 4
  ctx.stroke(stageEdge)
  ctx.stroke(new Path2D('M-5 -97 Q500 -255 1005 -97'))
  ctx.restore()
}

function hero(tools: Tools, card: PosterContent, images: ReviewImages | null, bottom: number) {
  const { ctx, rect, ramp, text } = tools
  arena(tools, bottom)
  const pair = card.portraits.length === 2
  const overview = card.kind === 'overview' || card.kind === 'extras'
  const y = overview ? top : 208
  const inset = overview ? 0 : 36
  const width = POSTER_WIDTH - inset * 2
  const height = bottom - y
  ctx.save()
  ctx.beginPath()
  ctx.rect(inset, y, width, height)
  ctx.clip()
  ctx.imageSmoothingQuality = 'high'
  card.portraits.forEach((id, i) => {
    const art = images?.covers.get(id)
    if (!art) {
      if (card.kind === 'postGame') {
        const avatar = images?.avatar
        if (avatar) ctx.drawImage(avatar, 404, y + height / 2 - 96, 192, 192)
        else text(card.champion, 500, y + height / 2 + 30, 89, white, inner - 60, 900, 'center')
      }
      return
    }
    const slot = width / card.portraits.length
    const x = inset + slot * i
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, slot, height)
    ctx.clip()
    const teemo = card.kind === 'extras' && card.teemoStat
    const artWidth = teemo ? slot * 1.24 : slot
    const h = Math.max(pair ? height * 1.24 : height, artWidth * art.naturalHeight / art.naturalWidth)
    const w = h * art.naturalWidth / art.naturalHeight
    const center = overview ? Math.min(612, w / 2) : x + slot / 2
    ctx.drawImage(art, center - w / 2, y - (h - height) * (teemo ? .16 : .31), w, h)
    ctx.restore()
  })
  // Keep the original splash colors. Only the edges catch the arena light.
  const { rim, beam, ink } = colors
  if (pair) rect(ramp(500, y, 500, bottom, rim, white, rim), 498, y, 4, height)
  if (overview) {
    rect(ramp(0, 0, 530, 0, '#00031baa', '#00031b00'), 0, y, 530, height)
    rect(ramp(0, bottom - 242, 0, bottom, ink + '00', ink + '99', beam), 0, bottom - 242, width, 242)
    text(String(card.year), 38, y + 214, 215, white, 376, 400)
  }
  if (!overview) rect(ramp(0, bottom - 45, 0, bottom, beam + '00', beam + '56'), 0, bottom - 45, 1000, 45)
  ctx.strokeStyle = ramp(0, 0, 1000, 0, rim, rim + '3a', rim + '48', rim)
  ctx.lineWidth = 4
  ctx.shadowColor = rim
  ctx.shadowBlur = 19
  ctx.strokeRect(inset, y, width, height)
  ctx.restore()
}

// Draw the translated sentence in reading order, keeping its highlighted values on the same line.
function sentence({ ctx, measure, text }: Tools, row: string[], baseline: number, note = '', scale = 1) {
  const parts = row.flatMap((value, i) => {
    if (i % 2 === 0) return [{ value, size: 46, weight: 700 }]
    const digits = /^(\d[\d,]*(?:\.\d+)?%?)(.*)$/.exec(value)
    if (!digits) return [{ value, size: 56, weight: 900 }]
    return [
      { value: digits[1], size: 70, weight: 400 },
      { value: digits[2], size: 46, weight: 700 },
    ]
  })
  const widths = parts.map(({ value, size, weight }) => measure(value, size, weight))
  const length = widths.reduce((sum, width) => sum + width, 0)
  if (note) text(note, 954, baseline + 34, 30, colors.label, inner, 700, 'right')
  ctx.save()
  ctx.translate(margin, baseline)
  ctx.scale(Math.min(scale, inner / length), scale)
  let x = 0
  parts.forEach(({ value, size, weight }, i) => {
    text(value, x, 0, size, weight === 700 ? colors.label : colors.value, widths[i] + 1, weight)
    x += widths[i]
  })
  ctx.restore()
}

function score({ text, measure }: Tools, value: string, x: number, y: number, size: number, width: number) {
  const [, number, unit] = /^(\d+(?:\.\d+)?%?)\s*(.*)$/.exec(value) ?? ['', value, '']
  const small = Math.round(size * .4)
  const suffix = unit ? Math.min(width * .42, measure(unit, small) + 12) : 0
  const digits = Math.min(width - suffix, measure(number, size, 400))
  text(number, x, y, size, colors.value, digits, 400)
  if (unit) text(unit, x + digits + 12, y - 3, small, colors.label, suffix - 12)
}

function report(tools: Tools, card: ReviewContent, images: ReviewImages | null) {
  const { text, rule, metrics, rect, ramp } = tools
  const { cover, name } = card
  const extras = card.kind === 'extras'
  const bottom = extras ? 613 + (5 - cover.rows.length) * 60 : 553
  hero(tools, card, images, bottom)
  if (name) text(name, margin, bottom - 187, 45)
  text(cover.report, margin - 5, bottom - 44, 136, white, 776, 900)

  if (extras) {
    const count = cover.rows.length
    const padding = count < 5 ? 254 : 206
    const step = Math.min(174, (footer - bottom - padding) / Math.max(1, count - 1))
    const start = (bottom + footer - step * (count - 1)) / 2 + 36
    cover.rows.forEach((row, i) => {
      sentence(tools, row, start + step * i, card.funStats[i].note, Math.min(1.45, step / 96))
    })
    return
  }

  cover.rows.forEach((row, index) => sentence(tools, row, 681 + index * 374 / (cover.rows.length - 1)))
  rule(1100)
  const title = cover.award.split('\n')
  const size = title.length > 1 ? 66 : 118
  const bounds = title.map(line => metrics(line, size, 900))
  const width = Math.min(564, Math.ceil(Math.max(...bounds.map(line => line.width))))
  const height = title.length > 1 ? 158 : 132
  const centerY = (1100 + footer) / 2
  const right = POSTER_WIDTH - 20
  const left = right - width - 62
  text(cover.awardLabel, margin, 1207, 42, colors.label, Math.min(313, left - margin - 24))
  rect(ramp(left, 0, right, 0, colors.beam, colors.ink), left, centerY - height / 2, right - left, height)
  title.forEach((line, i) => {
    const { actualBoundingBoxAscent, actualBoundingBoxDescent } = bounds[i]
    const y = centerY + (i - (title.length - 1) / 2) * 75
    text(line, (left + right) / 2, y + (actualBoundingBoxAscent - actualBoundingBoxDescent) / 2, size, colors.value, width, 900, 'center')
  })
}

function scoreStrip(tools: Tools, card: ReviewContent) {
  const { rect, text, rule } = tools
  rule(1057)
  card.facts.forEach(([label, value], i) => {
    const x = margin + 315 * i
    if (i) rect(colors.paper + '66', x - 29, 1091, 2, 153)
    score(tools, value, x, 1182, 111, 263)
    text(label, x, 1242, 37, colors.label, 261)
  })
}

function wall(tools: Tools, card: ReviewContent, images: ReviewImages | null) {
  const { rect, text, rule } = tools
  const { outcomes, grid, wins, losses } = card.cover
  hero(tools, card, images, 553)
  if (card.name) text(card.name, margin, 380, 40)
  text(card.championLabel, margin, 495, 42, white, 335)
  text(card.champion, 950, 508, 108, white, 526, 900, 'right')
  card.metrics.slice(0, 2).forEach(([label, value], i) => {
    const x = margin + 477 * i
    score(tools, value, x, 711, 139, 423)
    text(label, x, 767, 41, colors.label, 414)
  })
  rule(794)
  text(grid, margin, 852, 37, colors.label, 402)
  rect(colors.win, 518, 821, 31, 31)
  text(wins, 564, 852, 38, white, 162)
  rect(colors.loss, 746, 821, 31, 31)
  text(losses, 792, 852, 38, white, 162)
  // Fit every result in time order, from a single game through the history limit.
  const across = outcomes.length <= 16 ? outcomes.length : Math.ceil(Math.sqrt(outcomes.length * inner / 162))
  const rows = Math.ceil(outcomes.length / across)
  const step = Math.min(104, inner / across, 162 / rows)
  const gap = Math.min(8, step * .15)
  const left = (1000 - across * step + gap) / 2
  const first = 957 - (rows * step - gap) / 2
  outcomes.forEach((win, i) => {
    rect(win ? colors.win : colors.loss, left + i % across * step, first + Math.floor(i / across) * step, step - gap, step - gap)
  })
  scoreStrip(tools, card)
}

function splitLines(value: string) {
  const chars = Array.from(value)
  const mid = Math.ceil(chars.length / 2)
  let split = mid
  for (let i = 0; i < mid / 2; i++) {
    const at = [mid - i, mid + i].find(pos => /[，。！？、…：\s]/.test(chars[pos - 1]))
    if (at) { split = at; break }
  }
  return [chars.slice(0, split).join('').trim(), chars.slice(split).join('').trim()]
}

function quote({ text, measure }: Tools, value: string, y: number) {
  if (measure(value, 45) <= inner * 1.13) {
    text(value, margin, y, 45)
    return
  }
  const [first, second] = splitLines(value)
  text(first, margin, y - 26, 41)
  text(second, margin, y + 27, 41)
}

function profile(tools: Tools, card: ReviewContent, images: ReviewImages | null) {
  const { text } = tools
  hero(tools, card, images, 677)
  const rows = card.title.split('\n')
  if (rows.length > 1) {
    rows.forEach((line, i) => text(line, 42, 860 + i * 137, 123, white, inner, 900))
  } else {
    text(card.title, 38, 900, 179, white, inner, 900)
    quote(tools, card.line, 991)
  }
  scoreStrip(tools, card)
}

function highlight(tools: Tools, card: PosterContent, images: ReviewImages | null) {
  const { ctx, text, rule, measure } = tools
  const match = card.kind === 'postGame'
  const bothRows = match && card.augments.length > 0 && card.items.length > 0
  // Keep the match metrics anchored above the footer. Give unused rows back to the splash.
  let divider = 963
  if (match) {
    if (bothRows) divider = 864
    else if (card.augments.length) divider = 948
    else if (card.items.length) divider = 1000
    else divider = 1116
  }
  const scoreY = match ? divider - (card.line ? 140 : 54) : 808
  hero(tools, card, images, scoreY - (bothRows ? 208 : 240))
  text(card.title.replaceAll(' ', ''), 40, scoreY, bothRows ? 180 : 202, white, 920, 400)
  if (card.line) quote(tools, card.line, scoreY + 83)
  rule(divider)
  const icons = (labels: string[], assets: (HTMLImageElement | null)[], y: number, augments: boolean) => {
    if (!labels.length) {
      if (!match) text(augments ? card.emptyAugments : card.emptyItems, 500, y + 12, 35, colors.paper, inner, 600, 'center')
      return
    }
    const step = Math.min(inner / labels.length, augments ? 232 : 134)
    const size = augments ? 93 : match ? 84 : 96
    labels.forEach((label, i) => {
      const x = 500 + (i - (labels.length - 1) / 2) * step
      const icon = assets[i]
      if (icon) {
        ctx.drawImage(icon, x - size / 2, y - size / 2, size, size)
        if (!augments) return
      }
      const baseline = icon ? y + 86 : y + 11
      if (match && measure(label, 31) > (step - 10) * 1.4) {
        const [first, second] = splitLines(label)
        text(first, x, baseline - 15, 26, white, step - 10, 700, 'center')
        text(second, x, baseline + 10, 26, white, step - 10, 700, 'center')
      } else {
        text(label, x, baseline, 31, white, step - 10, 700, 'center')
      }
    })
  }
  icons(card.augments, images?.augments || [], match ? divider + 72 : 1042, true)
  icons(card.items, images?.items || [], match ? 1098 : 1210, false)
  if (match) {
    const step = inner / card.metrics.length
    card.metrics.forEach(([label, value], i) => {
      const x = margin + (i + .5) * step
      text(value, x, 1225, 60, white, step - 20, 400, 'center')
      text(label, x, 1264, 30, colors.label, step - 12, 700, 'center')
    })
  }
}

function late(tools: Tools, card: ReviewContent, images: ReviewImages | null) {
  const { text, rule } = tools
  hero(tools, card, images, 642)
  text(card.title, 39, 940, 268, white, 920, 400)
  text(card.line, margin, 1030, 55, white, inner, 900)
  rule(1092)
  text(card.story[0], margin, 1203, 43, colors.label, 360)
  text(card.story[1], 948, 1235, 111, colors.value, 515, 900, 'right')
}

function run(tools: Tools, card: ReviewContent, images: ReviewImages | null) {
  const { rect, text, rule } = tools
  hero(tools, card, images, 651)
  sentence(tools, card.title.split(/(\d+)/), 898, '', 2.32)
  rule(989)
  text(card.story[0], margin, 1082, 65, white, 463)
  text(card.story[1], 954, 1082, 60, colors.value, 401, 700, 'right')
  const step = inner / card.results.length
  card.results.forEach((win, i) => {
    const x = margin + i * step
    const gap = i === card.results.length - 1 ? 0 : Math.min(9, step * .1)
    rect(win ? colors.win : colors.loss, x, 1128, step - gap, 106)
    if (step >= 64) text(win ? '✓' : '×', x + (step - gap) / 2, 1206, 74, colors.value, step - 20, 900, 'center')
  })
}

export function drawReview(canvas: HTMLCanvasElement, card: PosterContent, images: ReviewImages | null) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.reset()
  const tools = posterTools(ctx)
  if (card.kind === 'postGame') {
    highlight(tools, card, images)
  } else {
    const draw = { overview: card.cover.style === 'wall' ? wall : report, persona: profile, highlight, duo: profile, late, extras: report, run }
    draw[card.kind](tools, card, images)
  }
  const nameInFrame = card.kind === 'postGame' && !images?.avatar && !images?.covers.get(card.portraits[0])
  masthead(tools, card, nameInFrame ? card.name : card.badge)
  signature(tools)
}
