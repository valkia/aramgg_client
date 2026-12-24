import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { runElectronTest } from '../../scripts/run-electron-test.mjs'

export async function runWindowTest(name, envPrefix) {
  const root = path.resolve(import.meta.dirname, '../..')
  await mkdir(path.join(root, '.runtime'), { recursive: true })
  const output = await mkdtemp(path.join(root, `.runtime/${name}-smoke-`))
  const dataDir = path.join(output, 'user-data')
  const entry = path.join(output, 'main.mjs')
  await build({
    entryPoints: [path.join(import.meta.dirname, `${name}-window-harness.ts`)],
    outfile: entry, bundle: true, packages: 'external', platform: 'node', format: 'esm', target: 'node22',
  })
  let logs = ''
  let report
  try {
    const { code, signal } = await runElectronTest({
      args: [entry], cwd: root, userData: dataDir,
      env: {
        [`${envPrefix}_ROOT`]: root,
        [`${envPrefix}_OUTPUT`]: output,
        [`${envPrefix}_DATA`]: dataDir,
      },
      onOutput: (_, text) => { logs += text },
    })
    report = JSON.parse(await readFile(path.join(output, 'report.json'), 'utf8'))
    if (code !== 0) throw new Error(`Electron exited with code ${code}, signal ${signal}`)
  } catch (error) {
    report = { ...report, passed: false, failures: [...(report?.failures ?? []), error.message] }
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
  } finally {
    await writeFile(path.join(output, 'electron.log'), logs)
  }
  console.log(JSON.stringify({ ...report, output, dataDir }, null, 2))
  if (!report.passed) process.exitCode = 1
}
