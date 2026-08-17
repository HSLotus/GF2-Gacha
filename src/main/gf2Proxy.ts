import { spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import path from 'node:path'

import { Proxy as HttpMitmProxy, type IProxy } from 'http-mitm-proxy'

const GF2_GACHA_HOST = 'gf2-gacha-record.sunborngame.com'
const DEFAULT_PORT = 8899

export type Gf2ProxyResult = {
  success: boolean
  port?: number
  data?: unknown
  error?: string
}

export type Gf2InstallCertOptions = {
  scope?: 'user' | 'machine'
  interactive?: boolean
  sslCaDir?: string
}

type Gf2CertStore = 'CurrentUser' | 'LocalMachine'

export type Gf2CertStatus = {
  installed: boolean
  store?: Gf2CertStore
  thumbprint: string
}

type Gf2InstallCertResult = {
  ok: boolean
  alreadyInstalled?: boolean
  store?: Gf2CertStore
  thumbprint?: string
  stdout?: string
}

type StartProxyOptions = {
  port?: number
  sslCaDir?: string
}

const tokenEmitter = new EventEmitter()

let proxyInstance: IProxy | null = null
let currentPort: number | null = null
let currentSslCaDir = path.join(process.cwd(), '.http-mitm-proxy')

export const extractGF2Authorization = (
  host: string,
  requestPath: string,
  authorization: string | string[] | undefined
): string => {
  if (!host.includes(GF2_GACHA_HOST) || !requestPath.startsWith('/list')) {
    return ''
  }
  return String(
    Array.isArray(authorization) ? (authorization[0] ?? '') : (authorization ?? '')
  ).trim()
}

const isConnectionResetError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false
  }
  const socketError = error as NodeJS.ErrnoException
  return (
    socketError.code === 'ECONNRESET' || socketError.errno === -4077 || socketError.errno === -54
  )
}

export const filterExpectedSocketResets = (socket: Duplex): void => {
  const originalOn = socket.on
  socket.on = function (this: Duplex, event, listener) {
    if (event !== 'error') {
      return originalOn.call(this, event, listener)
    }

    const filteredListener = ((error: unknown, ...args: unknown[]) => {
      if (!isConnectionResetError(error)) {
        Reflect.apply(listener, this, [error, ...args])
      }
    }) as typeof listener
    return originalOn.call(this, event, filteredListener)
  } as typeof socket.on
}

class Gf2HttpMitmProxy extends HttpMitmProxy {
  override _onHttpServerConnect(req: IncomingMessage, socket: Duplex, head: Buffer): unknown {
    filterExpectedSocketResets(socket)
    return super._onHttpServerConnect(req, socket, head)
  }
}

const wait = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

const findCaFile = (sslCaDir = currentSslCaDir): string | null => {
  const candidates = [
    path.join(sslCaDir, 'certs', 'ca.pem'),
    path.join(sslCaDir, 'certs', 'ca.crt'),
    path.join(sslCaDir, 'certs', 'ca.cer'),
    path.join(sslCaDir, 'keys', 'ca.pem'),
    path.join(sslCaDir, 'ca.pem'),
    path.join(sslCaDir, 'ca.crt'),
    path.join(sslCaDir, 'ca.cer')
  ]

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }

  return null
}

const runPowerShell = async (command: string): Promise<{ ok: true; stdout: string }> => {
  return await new Promise((resolve, reject) => {
    const ps = spawn(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
      {
        windowsHide: true
      }
    )
    let stdout = ''
    let stderr = ''

    ps.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })

    ps.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    ps.on('close', (code) => {
      if (code === 0) {
        resolve({ ok: true, stdout })
        return
      }

      reject(new Error(stderr || `PowerShell command failed with exit code ${code ?? -1}`))
    })
  })
}

const getCertificateThumbprint = (caFile: string): string => {
  return new X509Certificate(readFileSync(caFile)).fingerprint.replaceAll(':', '').toUpperCase()
}

const registryKeyExists = async (key: string): Promise<boolean> => {
  return await new Promise((resolve) => {
    const query = spawn('reg.exe', ['query', key], {
      stdio: 'ignore',
      windowsHide: true
    })

    query.on('error', () => resolve(false))
    query.on('close', (code) => resolve(code === 0))
  })
}

const findInstalledCertificate = async (thumbprint: string): Promise<Gf2CertStore | undefined> => {
  const stores: Array<{ name: Gf2CertStore; key: string }> = [
    {
      name: 'CurrentUser',
      key: `HKCU\\SOFTWARE\\Microsoft\\SystemCertificates\\Root\\Certificates\\${thumbprint}`
    },
    {
      name: 'LocalMachine',
      key: `HKLM\\SOFTWARE\\Microsoft\\SystemCertificates\\Root\\Certificates\\${thumbprint}`
    }
  ]

  for (const store of stores) {
    if (await registryKeyExists(store.key)) {
      return store.name
    }
  }

  return undefined
}

const createProxy = (port: number, sslCaDir: string): IProxy => {
  const proxy = new Gf2HttpMitmProxy()

  proxy.onError(() => {})

  proxy.onConnect((req, socket, head, callback) => {
    try {
      const url = req.url || ''
      const [host, portText] = url.split(':')
      const targetPort = Number(portText) || 443

      if (host && host.includes(GF2_GACHA_HOST)) {
        callback()
        return
      }

      const serverSocket = net.connect(targetPort, host, () => {
        socket.write('HTTP/1.1 200 OK\r\n\r\n')
        if (head && head.length) {
          serverSocket.write(head)
        }
        socket.pipe(serverSocket)
        serverSocket.pipe(socket)
      })

      serverSocket.on('error', () => {
        socket.end()
      })
    } catch {
      socket.end()
    }
  })

  proxy.onRequest((ctx, callback) => {
    const host =
      ctx.proxyToServerRequestOptions?.host || ctx.proxyToServerRequestOptions?.headers?.host || ''
    const requestPath = ctx.clientToProxyRequest.url || ''

    const token = extractGF2Authorization(
      String(host),
      requestPath,
      ctx.clientToProxyRequest.headers['authorization']
    )
    if (token) tokenEmitter.emit('token', token)

    callback()
  })

  proxy.listen({ host: '127.0.0.1', port, sslCaDir })
  return proxy
}

const ensureCaFileReady = async (sslCaDir: string): Promise<string> => {
  const existingFile = findCaFile(sslCaDir)
  if (existingFile) {
    return existingFile
  }

  const probe = new HttpMitmProxy()

  await new Promise<void>((resolve, reject) => {
    try {
      probe.listen({ host: '127.0.0.1', port: 0, sslCaDir }, () => resolve())
    } catch (error) {
      reject(error)
    }
  })

  await wait(150)
  probe.close()

  const createdFile = findCaFile(sslCaDir)
  if (!createdFile) {
    throw new Error('未找到 CA 证书，请先启动一次 GF2 代理')
  }

  return createdFile
}

export const startProxy = async (options: StartProxyOptions = {}): Promise<Gf2ProxyResult> => {
  const port = options.port ?? DEFAULT_PORT
  const sslCaDir = options.sslCaDir || currentSslCaDir

  currentSslCaDir = sslCaDir

  if (proxyInstance) {
    return { success: true, port: currentPort ?? port }
  }

  try {
    proxyInstance = createProxy(port, sslCaDir)
    currentPort = port
    return { success: true, port }
  } catch (error) {
    proxyInstance = null
    currentPort = null
    return {
      success: false,
      error: error instanceof Error ? error.message : '启动 GF2 代理失败'
    }
  }
}

export const stopProxy = async (): Promise<Gf2ProxyResult> => {
  if (!proxyInstance) {
    return { success: true }
  }

  try {
    await new Promise<void>((resolve) => {
      proxyInstance?.close()
      resolve()
    })
  } finally {
    proxyInstance = null
    currentPort = null
  }

  return { success: true }
}

export const onToken = (handler: (token: string) => void): (() => void) => {
  tokenEmitter.on('token', handler)
  return () => {
    tokenEmitter.off('token', handler)
  }
}

export const getCACertStatus = async (sslCaDir = currentSslCaDir): Promise<Gf2CertStatus> => {
  if (process.platform !== 'win32') {
    throw new Error('GF2 Token 自动获取仅支持 Windows')
  }

  const caFile = await ensureCaFileReady(sslCaDir)
  const thumbprint = getCertificateThumbprint(caFile)
  const store = await findInstalledCertificate(thumbprint)
  return { installed: Boolean(store), store, thumbprint }
}

export const installCACert = async (
  options: Gf2InstallCertOptions = {}
): Promise<Gf2InstallCertResult> => {
  if (process.platform !== 'win32') {
    throw new Error('当前仅支持 Windows 自动导入证书')
  }

  const sslCaDir = options.sslCaDir || currentSslCaDir
  const scope = options.scope ?? 'user'
  const interactive = options.interactive ?? false
  const caFile = await ensureCaFileReady(sslCaDir)
  const thumbprint = getCertificateThumbprint(caFile)
  const installedStore = await findInstalledCertificate(thumbprint)

  if (installedStore) {
    return {
      ok: true,
      alreadyInstalled: true,
      store: installedStore,
      thumbprint
    }
  }

  if (interactive) {
    return await new Promise((resolve, reject) => {
      const proc = spawn('rundll32.exe', ['cryptext.dll,CryptExtAddCER', caFile], {
        windowsHide: false
      })

      proc.on('error', reject)
      proc.on('spawn', () => {
        resolve({ ok: true, thumbprint })
      })
    })
  }

  return await new Promise((resolve, reject) => {
    const storeLocation =
      scope === 'machine' ? 'Cert:\\LocalMachine\\Root' : 'Cert:\\CurrentUser\\Root'
    const ps = spawn(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Import-Certificate -FilePath '${caFile.replace(/'/g, "''")}' -CertStoreLocation '${storeLocation}'`
      ],
      { windowsHide: true }
    )
    let stdout = ''
    let stderr = ''

    ps.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })

    ps.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    ps.on('close', (code) => {
      if (code === 0) {
        resolve({ ok: true, thumbprint, stdout })
        return
      }

      reject(new Error(stderr || `导入证书失败，退出码 ${code ?? -1}`))
    })
  })
}

export const setIEProxy = async (host = '127.0.0.1', port = DEFAULT_PORT): Promise<unknown> => {
  const server = `${host}:${port}`
  return await runPowerShell(`
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name ProxyEnable -Type DWord -Value 1;
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name ProxyServer -Type String -Value '${server}';
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name ProxyOverride -Type String -Value 'localhost;127.0.0.1;<local>';
`)
}

export const unsetIEProxy = async (): Promise<unknown> => {
  return await runPowerShell(`
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name ProxyEnable -Type DWord -Value 0;
`)
}

export const setWinHttpProxy = async (
  host = '127.0.0.1',
  port = DEFAULT_PORT
): Promise<unknown> => {
  return await runPowerShell(`netsh winhttp set proxy ${host}:${port}`)
}

export const resetWinHttpProxy = async (): Promise<unknown> => {
  return await runPowerShell('netsh winhttp reset proxy')
}
