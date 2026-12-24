import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const keychainError = /keychain_password_mac\.mm|keychain lookup failed|errSecNoDefaultKeychain|loginKC:queryCreate|MacOS error: -25307/i

// The account database is independent of HOME. os.homedir() would trust the override.
function checkMacHome(env) {
  const home = os.userInfo().homedir
  if (env.HOME !== home || (env.CFFIXED_USER_HOME && env.CFFIXED_USER_HOME !== home)) {
    throw new Error('Refusing to run Electron with a temporary HOME or CFFIXED_USER_HOME. Use a fresh userData directory instead.')
  }
}

export async function runElectronTest({
  executable, args, userData, cwd = process.cwd(), env = {}, timeoutMs = 45000,
  onOutput = (stream, text) => process[stream].write(text),
}) {
  const platform = os.platform()
  const mac = platform === 'darwin'
  const childEnv = { ...process.env, ...env, ARAMGG_ANALYTICS_ENABLED: 'false' }
  delete childEnv.ELECTRON_RUN_AS_NODE
  if (mac) checkMacHome(childEnv)
  if (!path.isAbsolute(userData) || args.some(arg => /^--?(user-data-dir|use-mock-keychain)(=|$)/i.test(arg))) {
    throw new Error('Provide a fresh absolute userData path and leave isolation switches to the test launcher.')
  }
  // Exclusive creation prevents accidentally opening an existing profile with mock encryption.
  await mkdir(userData, { mode: 0o700 })
  const switches = [`--user-data-dir=${userData}`]
  if (mac) switches.unshift('--use-mock-keychain')
  const binary = executable || process.env.ARAMGG_ELECTRON_BINARY || (await import('electron')).default
  const child = spawn(binary, [...switches, ...args], {
    cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let failure
  function stop(reason) {
    if (failure) return
    failure = new Error(reason)
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
    if (platform === 'win32') {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'])
    } else {
      child.kill('SIGKILL')
    }
  }
  for (const stream of ['stdout', 'stderr']) {
    let tail = ''
    child[stream].setEncoding('utf8').on('data', text => {
      onOutput(stream, text)
      if (!mac) return
      const chunk = tail + text
      if (keychainError.test(chunk)) stop('Unexpected macOS keychain access during Electron test. Stop and check isolation before retrying.')
      tail = chunk.slice(-64)
    })
  }
  const timer = setTimeout(() => stop(`Electron test exceeded ${timeoutMs}ms`), timeoutMs)
  try {
    const result = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
    if (failure) throw failure
    return result
  } finally {
    clearTimeout(timer)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [entry, ...args] = process.argv.slice(2)
  if (!entry || entry.startsWith('-')) throw new Error('Usage: node scripts/run-electron-test.mjs <test-entry> [args...]')
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'aramgg-electron-test-'))
  try {
    const result = await runElectronTest({
      args: [path.resolve(entry), ...args],
      userData: path.join(temporary, 'user-data'),
    })
    process.exitCode = result.code ?? 1
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
