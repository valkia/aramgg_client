const { readdir, rm, readFile } = require('node:fs/promises')
const { createHash } = require('node:crypto')
const path = require('node:path')

const KEEP_LOCALES = new Set(['en-US.pak', 'zh-CN.pak', 'zh-TW.pak', 'ko.pak'])
async function pruneLocales(appOutDir) {
  const localesDir = path.join(appOutDir, 'locales')

  let entries = []
  try {
    entries = await readdir(localesDir, { withFileTypes: true })
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return { removed: 0 }
  }

  let removed = 0
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.pak') || KEEP_LOCALES.has(entry.name)) {
      continue
    }

    await rm(path.join(localesDir, entry.name), { force: true })
    removed += 1
  }

  return { removed }
}

module.exports = async function afterPack(context) {
  const resources = context.packager.getResourcesDir(context.appOutDir)
  const koreanModel = path.join(resources, 'paddleocr', 'rec-ko')
  for (const [file, sha256] of Object.entries({
    'inference.onnx': '92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08',
    'inference.yml': 'f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998',
  })) {
    const bytes = await readFile(path.join(koreanModel, file))
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
      throw new Error(`Korean PaddleOCR file does not match the bundled model: ${file}`)
    }
  }
  const localeResult = await pruneLocales(context.appOutDir)

  console.log(
    `[afterPack] removed ${localeResult.removed} Electron locale files; ` +
      'kept Electron runtime ffmpeg.dll; left app.asar.unpacked intact for Electron ASAR integrity'
  )
}
