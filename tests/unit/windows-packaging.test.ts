import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const afterPack = require('../../scripts/after-pack.cjs')
const { createPackage } = require('@electron/asar')

it('keeps the Windows platform matcher scoped to the build output', () => {
  const { build } = require('../../package.json')
  expect(build.win.files.filter((entry: string) => !entry.startsWith('!'))).toEqual(['package.json'])
})

it.each(['.env.local', '.runtime/log.txt', 'src/main.ts', 'dist/.ENV.production'])(
  'rejects a Windows archive containing %s before creating the installer',
  async (file) => {
    const root = await mkdtemp(path.join(tmpdir(), 'aramgg-asar-'))
    try {
      const source = path.join(root, 'source')
      const entry = path.join(source, file)
      await mkdir(path.dirname(entry), { recursive: true })
      await writeFile(entry, 'test fixture')
      await createPackage(source, path.join(root, 'app.asar'))
      await expect(afterPack({
        appOutDir: root,
        electronPlatformName: 'win32',
        packager: { getResourcesDir: () => root },
      })).rejects.toThrow('Unexpected Windows app.asar entry')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
)
