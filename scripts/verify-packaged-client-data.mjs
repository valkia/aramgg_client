import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

assert.ok(process.argv[2], 'Provide the packaged client-data directory')
const root = path.resolve(process.argv[2])
const locales = [
  ['zh-CN', 'current.json', 'versions'],
  ['en-US', 'current.en-US.json', 'versions/en-US'],
  ['zh-TW', 'current.zh-TW.json', 'versions/zh-TW'],
  ['ko-KR', 'current.ko-KR.json', 'versions/ko-KR'],
  ['zh-MY', 'current.zh-MY.json', 'versions/zh-MY'],
]
const requiredFiles = [
  'manifest.json', 'augments.json', 'champions.json', 'items.json', 'champion-shards/index.json',
]

for (const [locale, pointer, prefix] of locales) {
  const current = JSON.parse(await readFile(path.join(root, pointer), 'utf8'))
  assert.equal(current.locale, locale, `Packaged locale mismatch in ${pointer}`)
  assert.ok(current.dataVersion, `Missing dataVersion in ${pointer}`)
  const versionDir = path.join(root, prefix, current.dataVersion)
  for (const file of requiredFiles) await access(path.join(versionDir, file))
  const shards = (await readdir(path.join(versionDir, 'champion-shards'), { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && entry.name !== 'index.json')
  // 按版本清单、索引和英雄全集验收，分片大小可随数据版本变化。
  const readJson = async file => JSON.parse(await readFile(path.join(versionDir, file), 'utf8'))
  const [manifest, index, roster] = await Promise.all([
    readJson('manifest.json'), readJson('champion-shards/index.json'), readJson('champions.json'),
  ])
  assert.equal(manifest.locale, locale)
  assert.equal(roster.locale, locale)
  for (const file of [manifest, index, roster]) assert.equal(file.dataVersion, current.dataVersion)
  assert.ok(shards.length > 0, `Missing ${locale} champion shards`)
  assert.equal(shards.length, current.bundledShardCount)
  assert.equal(shards.length, manifest.championShards.count)
  assert.equal(shards.length, index.shards.length)
  const files = manifest.files.filter(file => /^champion-shards\/\d+\.json$/.test(file.path))
  assert.equal(files.length, shards.length)
  const ids = []
  for (const { name } of shards) {
    const file = 'champion-shards/' + name
    const meta = files.find(entry => entry.path === file)
    const entry = index.shards.find(item => item.path === file)
    assert.ok(meta && entry, `Unexpected ${locale} shard: ${name}`)
    const bytes = await readFile(path.join(versionDir, file))
    assert.equal(bytes.length, meta.bytes, `Incorrect size for ${locale} ${name}`)
    assert.equal('sha256-' + createHash('sha256').update(bytes).digest('hex'), meta.hash, `Incorrect hash for ${locale} ${name}`)
    const shard = JSON.parse(bytes.toString())
    assert.equal(shard.dataVersion, current.dataVersion)
    assert.equal(shard.shardId, entry.id)
    const actual = Object.keys(shard.champions)
    assert.deepEqual(actual.sort(), entry.championIds.map(String).sort(), `Incorrect index for ${locale} ${name}`)
    ids.push(...actual)
  }
  assert.ok(ids.length > 0 && new Set(ids).size === ids.length, `Empty or duplicate ${locale} champion data`)
  assert.deepEqual(ids.sort(), roster.data.map(champion => String(champion.id)).sort(), `Incomplete ${locale} champion data`)
  console.log(
    `Packaged client-data locale=${locale} dataVersion=${current.dataVersion} ` +
    `gamePatch=${current.gamePatch} files=${current.bundledFileCount} ` +
    `shards=${shards.length} bytes=${current.bundledBytes}`,
  )
}
