import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runElectronTest } from '../../scripts/run-electron-test.mjs'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

let root: string
const home = os.userInfo().homedir
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'electron test-'))
  vi.spyOn(os, 'platform').mockReturnValue('darwin')
  vi.stubEnv('HOME', home)
  vi.stubEnv('CFFIXED_USER_HOME', undefined)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

function simulateElectron(write?: (stdout: PassThrough, stderr: PassThrough) => void) {
  const child = Object.assign(new EventEmitter(), {
    pid: 123, exitCode: null, signalCode: null,
    stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
  })
  vi.mocked(spawn).mockImplementationOnce(() => {
    queueMicrotask(() => {
      write?.(child.stdout, child.stderr)
      child.emit('close', 0, null)
    })
    return child as unknown as ChildProcess
  })
  return child
}

function options() {
  return { executable: 'test-electron', args: ['test.mjs'], userData: path.join(root, 'profile') }
}

it('isolates Mac test scripts before the entry loads and never reuses the same profile', async () => {
  const launch = options()
  simulateElectron()
  await runElectronTest({ ...launch, env: { ELECTRON_RUN_AS_NODE: '1', TEST_MARKER: 'yes' } })
  const [, args, spawnOptions] = vi.mocked(spawn).mock.calls[0]
  expect(args).toEqual(['--use-mock-keychain', `--user-data-dir=${launch.userData}`, 'test.mjs'])
  expect(spawnOptions?.env).toMatchObject({ HOME: home, TEST_MARKER: 'yes' })
  expect(spawnOptions?.env).not.toHaveProperty('ELECTRON_RUN_AS_NODE')
  await expect(runElectronTest(launch)).rejects.toMatchObject({ code: 'EEXIST' })
  expect(spawn).toHaveBeenCalledTimes(1)
})

it('blocks temporary homes from both the parent shell and inline test overrides before spawning', async () => {
  await expect(runElectronTest({ ...options(), env: { CFFIXED_USER_HOME: root } })).rejects.toThrow('CFFIXED_USER_HOME')
  await expect(runElectronTest({ ...options(), env: { HOME: root } })).rejects.toThrow('HOME')
  vi.stubEnv('HOME', root)
  await expect(runElectronTest(options())).rejects.toThrow('HOME')
  expect(spawn).not.toHaveBeenCalled()
})

it.each(['--user-data-dir=/another', '--user-data-dir', '--use-mock-keychain=false'])(
  'rejects conflicting %s from a temporary script', async (arg) => {
    await expect(runElectronTest({ ...options(), args: ['script.mjs', arg] })).rejects.toThrow('isolation switches')
    expect(spawn).not.toHaveBeenCalled()
  },
)

it('stops a Mac test on split keychain diagnostics even if the child reports success', async () => {
  const child = simulateElectron((stdout, stderr) => {
    stderr.write('Keychain look')
    stderr.write('up failed')
    stdout.write('keychain_password_mac.mm')
  })
  const onOutput = vi.fn()
  await expect(runElectronTest({ ...options(), onOutput })).rejects.toThrow('keychain access')
  expect(onOutput).toHaveBeenCalledTimes(3)
  expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL')
})

it.each(['darwin', 'win32', 'linux'] as const)('keeps the packaged smoke opt-in on %s', async platform => {
  vi.spyOn(os, 'platform').mockReturnValue(platform)
  simulateElectron()
  const launch = { ...options(), args: ['--release-smoke-test'], env: { ARAMGG_RELEASE_SMOKE_TEST: '1' } }
  await runElectronTest(launch)
  const [, args, spawnOptions] = vi.mocked(spawn).mock.calls[0]
  expect(args).toContain('--release-smoke-test')
  expect(args).toContain(`--user-data-dir=${launch.userData}`)
  expect(args?.includes('--use-mock-keychain')).toBe(platform === 'darwin')
  expect(spawnOptions?.env?.ARAMGG_RELEASE_SMOKE_TEST).toBe('1')
})
