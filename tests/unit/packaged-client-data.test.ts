import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'

it('accepts manifest-sized packages and rejects missing, damaged or incomplete shards', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aramgg-packaged-data-'))
  const version = '16.24.2'
  const verify = () => execFileSync(process.execPath, ['scripts/verify-packaged-client-data.mjs', root], {
    encoding: 'utf8', stdio: 'pipe',
  })
  const file = 'champion-shards/0.json'
  const shard = JSON.stringify({ dataVersion: version, shardId: 0, champions: { 103: { id: 103 } } })
  const hash = 'sha256-' + createHash('sha256').update(shard).digest('hex')
  try {
    for (const locale of ['zh-CN', 'en-US', 'zh-TW', 'ko-KR', 'zh-MY']) {
      const prefix = locale === 'zh-CN' ? '' : locale
      const dir = path.join(root, 'versions', prefix, version)
      const meta = { dataVersion: version, locale }
      await mkdir(path.join(dir, 'champion-shards'), { recursive: true })
      await writeFile(path.join(root, prefix ? `current.${locale}.json` : 'current.json'),
        JSON.stringify({ ...meta, bundledShardCount: 1 }))
      await writeFile(path.join(dir, 'manifest.json'), JSON.stringify({
        ...meta, championShards: { count: 1 }, files: [{ path: file, hash, bytes: Buffer.byteLength(shard) }],
      }))
      await writeFile(path.join(dir, 'champion-shards/index.json'), JSON.stringify({
        dataVersion: version, shards: [{ id: 0, path: file, championIds: [103] }],
      }))
      await writeFile(path.join(dir, file), shard)
      await writeFile(path.join(dir, 'champions.json'), JSON.stringify({ ...meta, data: [{ id: 103 }] }))
      for (const name of ['items.json', 'augments.json']) await writeFile(path.join(dir, name), '{}')
    }
    expect(verify()).toContain('Packaged client-data locale=zh-TW')
    const dir = path.join(root, 'versions', 'en-US', version)
    await rm(path.join(dir, file))
    expect(verify).toThrow(/Missing en-US champion shards/)
    await writeFile(path.join(dir, file), shard.replace('103', '104'))
    expect(verify).toThrow(/Incorrect hash/)
    await writeFile(path.join(dir, file), shard)
    await writeFile(path.join(dir, 'champions.json'), JSON.stringify({
      locale: 'en-US', dataVersion: version, data: [{ id: 103 }, { id: 104 }],
    }))
    expect(verify).toThrow(/Incomplete en-US champion data/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
