// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll, afterEach } from 'vitest'

type FakeSocket = {
  url: string
  options: { headers?: Record<string, string>; rejectUnauthorized?: boolean }
  readyState: number
  sent: Buffer[]
  terminated: boolean
  closeCalls: Array<unknown[]>
  emit: (event: string, ...args: unknown[]) => boolean
}

type Peer = {
  id: string
  request?: { url?: string }
  sent: Buffer[]
  closes: Array<{ code?: number; reason?: string }>
  send: (data: Buffer) => void
  close: (code?: number, reason?: string) => void
}

type Handlers = {
  open: (peer: Peer) => Promise<void> | void
  message: (peer: Peer, message: unknown) => void
  close: (peer: Peer) => void
  error: (peer: Peer) => void
}

const wsState = vi.hoisted(() => ({
  instances: [] as FakeSocket[],
  constructError: null as Error | null,
  sendError: null as Error | null
}))

vi.mock('ws', () => {
  class FakeWebSocket {
    static OPEN = 1
    static CLOSED = 3
    url: string
    options: { headers?: Record<string, string>; rejectUnauthorized?: boolean }
    readyState = 0
    sent: Buffer[] = []
    terminated = false
    closeCalls: Array<unknown[]> = []
    listeners = new Map<string, Array<(...args: unknown[]) => void>>()

    constructor(url: string, options?: { headers?: Record<string, string>; rejectUnauthorized?: boolean }) {
      if (wsState.constructError) throw wsState.constructError
      this.url = url
      this.options = options ?? {}
      wsState.instances.push(this as unknown as FakeSocket)
    }

    on(event: string, callback: (...args: unknown[]) => void) {
      const list = this.listeners.get(event) ?? []
      list.push(callback)
      this.listeners.set(event, list)
      return this
    }

    once(event: string, callback: (...args: unknown[]) => void) {
      const wrapper = (...args: unknown[]) => {
        this.off(event, wrapper)
        callback(...args)
      }
      return this.on(event, wrapper)
    }

    off(event: string, callback: (...args: unknown[]) => void) {
      const list = this.listeners.get(event)
      if (list) this.listeners.set(event, list.filter((item) => item !== callback))
      return this
    }

    removeAllListeners(event?: string) {
      if (event) this.listeners.delete(event)
      else this.listeners.clear()
      return this
    }

    emit(event: string, ...args: unknown[]) {
      const list = [...(this.listeners.get(event) ?? [])]
      for (const callback of list) callback(...args)
      return true
    }

    terminate() {
      this.terminated = true
      this.readyState = 3
    }

    send(data: Buffer) {
      if (wsState.sendError) throw wsState.sendError
      this.sent.push(Buffer.from(data))
    }

    close(...args: unknown[]) {
      this.closeCalls.push(args)
      this.readyState = 3
    }
  }
  return { WebSocket: FakeWebSocket }
})

const DEFAULT_QUERY = '/?node=pve&type=qemu&vmid=106&port=5900&vncticket=ticket%2B1&authToken=PVE%3Aroot%40pam%3Aabc'
const TICKET = 'PVE:root@pam:abc'

const setRuntimeConfig = (config: { proxmoxHost?: string }) => {
  const runtime = useRuntimeConfig()
  runtime.proxmoxHost = config.proxmoxHost ?? ''
  runtime.public.proxmoxHost = config.proxmoxHost ?? ''
}

const originalConsoleError = console.error
let handlers: Handlers
let peerCounter = 0

const createPeer = (url?: string): Peer => {
  const peer: Peer = {
    id: `peer-${++peerCounter}`,
    request: { url: url ?? DEFAULT_QUERY },
    sent: [],
    closes: [],
    send: (data: Buffer) => {
      peer.sent.push(Buffer.from(data))
    },
    close: (code?: number, reason?: string) => {
      peer.closes.push({ code, reason })
    }
  }
  return peer
}

const openPeer = async (peer: Peer): Promise<FakeSocket> => {
  const opening = handlers.open(peer)
  const socket = wsState.instances[wsState.instances.length - 1]
  expect(socket).toBeDefined()
  socket!.readyState = 1
  socket!.emit('open')
  await opening
  return socket!
}

beforeAll(async () => {
  vi.stubGlobal('defineWebSocketHandler', (value: unknown) => value)
  handlers = (await import('../../server/routes/_ws/vnc')).default as unknown as Handlers
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.clearAllMocks()
  wsState.instances = []
  wsState.constructError = null
  wsState.sendError = null
  setRuntimeConfig({ proxmoxHost: 'https://pve.example:8006' })
  console.error = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
  console.error = originalConsoleError
})

describe('VNC WebSocket proxy: request validation and URL building', () => {
  it('closes with 1008 when the request URL is missing', async () => {
    const peer = createPeer('')
    peer.request = undefined

    await handlers.open(peer)

    expect(peer.closes).toEqual([{ code: 1008, reason: 'URL de petición inválida' }])
    expect(wsState.instances).toHaveLength(0)
  })

  it('closes with 1008 when required query parameters are missing', async () => {
    const peer = createPeer('/?node=pve&vmid=106')

    await handlers.open(peer)

    expect(peer.closes).toEqual([{ code: 1008, reason: 'Faltan parámetros obligatorios' }])
    expect(wsState.instances).toHaveLength(0)
  })

  it('closes with 1011 when no host is configured or the host is invalid', async () => {
    setRuntimeConfig({})
    const missingHost = createPeer()
    await handlers.open(missingHost)
    expect(missingHost.closes).toEqual([{ code: 1011, reason: 'Host de Proxmox no configurado' }])

    setRuntimeConfig({ proxmoxHost: 'ftp://pve.example:8006' })
    const invalidHost = createPeer()
    await handlers.open(invalidHost)
    expect(invalidHost.closes).toEqual([{ code: 1011, reason: 'Host de Proxmox inválido' }])
    expect(wsState.instances).toHaveLength(0)
  })

  it('builds the wss URL and ticket cookie for HTTPS Proxmox hosts', async () => {
    const peer = createPeer()

    const opening = handlers.open(peer)
    const socket = wsState.instances[0]

    expect(socket.url).toBe(
      `wss://pve.example:8006/api2/json/nodes/pve/qemu/106/vncwebsocket?port=5900&vncticket=${encodeURIComponent('ticket+1')}`
    )
    expect(socket.options).toEqual({
      headers: {
        Origin: 'https://pve.example:8006',
        Cookie: `PVEAuthCookie=${encodeURIComponent(TICKET)}`
      },
      rejectUnauthorized: false
    })

    socket.readyState = 1
    socket.emit('open')
    await opening
    expect(peer.closes).toEqual([])
  })

  it('honors the host query parameter, switches to ws for http and uses Authorization for API tokens', async () => {
    const peer = createPeer(
      '/?node=pve&type=lxc&vmid=101&port=5901&vncticket=t%2B1&authToken=PVEAPIToken%3Duser%40pve%21token%3Dsecret&host=http%3A%2F%2F10.0.0.5%3A8006'
    )

    const socket = await openPeer(peer)

    expect(socket.url).toBe(
      'ws://10.0.0.5:8006/api2/json/nodes/pve/lxc/101/vncwebsocket?port=5901&vncticket=t%2B1'
    )
    expect(socket.options).toEqual({
      headers: {
        Origin: 'http://10.0.0.5:8006',
        Authorization: 'PVEAPIToken=user@pve!token=secret'
      },
      rejectUnauthorized: false
    })
  })

  it('truncates long close reasons to 123 UTF-8 bytes', async () => {
    wsState.constructError = new Error('é'.repeat(70))
    const peer = createPeer()

    await handlers.open(peer)

    expect(peer.closes[0]?.code).toBe(1011)
    const reason = peer.closes[0]?.reason ?? ''
    expect(Buffer.byteLength(reason, 'utf8')).toBeLessThanOrEqual(123)
    expect(reason).toBe('é'.repeat(61))
  })
})

describe('VNC WebSocket proxy: connection failures', () => {
  it('reports an unexpected HTTP response and terminates the Proxmox socket', async () => {
    const peer = createPeer()

    const opening = handlers.open(peer)
    const socket = wsState.instances[0]
    const resume = vi.fn()
    socket.emit('unexpected-response', {}, { statusCode: 401, statusMessage: 'Unauthorized', resume })
    await opening

    expect(resume).toHaveBeenCalled()
    expect(socket.terminated).toBe(true)
    expect(peer.closes).toEqual([{ code: 1011, reason: 'Proxmox rechazó la conexión (HTTP 401)' }])
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Proxmox rechazó la conexión para qemu 106 en nodo pve: HTTP 401 Unauthorized'
    )
  })

  it('reports a socket error before open', async () => {
    const peer = createPeer()

    const opening = handlers.open(peer)
    wsState.instances[0].emit('error', new Error('ECONNREFUSED'))
    await opening

    expect(peer.closes).toEqual([{ code: 1011, reason: 'No se pudo conectar con Proxmox' }])
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Error conectando con Proxmox para qemu 106 en nodo pve:',
      expect.any(Error)
    )
  })

  it('reports an early close before open', async () => {
    const peer = createPeer()

    const opening = handlers.open(peer)
    wsState.instances[0].emit('close', 1006, Buffer.alloc(0))
    await opening

    expect(peer.closes).toEqual([{ code: 1011, reason: 'Proxmox cerró la conexión antes de tiempo' }])
  })

  it('times out after 10 seconds and terminates the Proxmox socket', async () => {
    vi.useFakeTimers()
    const peer = createPeer()

    const opening = handlers.open(peer)
    const socket = wsState.instances[0]
    await vi.advanceTimersByTimeAsync(10000)
    await opening

    expect(socket.terminated).toBe(true)
    expect(peer.closes).toEqual([
      { code: 1011, reason: 'Tiempo de espera agotado conectando con Proxmox' }
    ])
  })
})

describe('VNC WebSocket proxy: message forwarding and cleanup', () => {
  it('forwards messages from Proxmox to the client and logs send failures', async () => {
    const peer = createPeer()
    const socket = await openPeer(peer)

    socket.emit('message', Buffer.from('RFB 003.008'))
    expect(peer.sent.map((chunk) => chunk.toString())).toEqual(['RFB 003.008'])

    peer.send = () => {
      throw new Error('client gone')
    }
    socket.emit('message', Buffer.from('after throw'))
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Error enviando mensaje al cliente para qemu 106 en nodo pve:',
      expect.any(Error)
    )
  })

  it('forwards client messages to Proxmox only when the socket is open', async () => {
    const peer = createPeer()
    const socket = await openPeer(peer)

    handlers.message(peer, { rawData: Buffer.from('client-data') })
    expect(socket.sent.map((chunk) => chunk.toString())).toEqual(['client-data'])

    handlers.message(peer, {})
    expect(socket.sent).toHaveLength(1)

    socket.readyState = 3
    handlers.message(peer, { rawData: Buffer.from('ignored-closed') })
    expect(socket.sent).toHaveLength(1)

    socket.readyState = 1
    wsState.sendError = new Error('send failed')
    handlers.message(peer, { rawData: Buffer.from('after-error') })
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Error reenviando mensaje a Proxmox:',
      expect.any(Error)
    )
  })

  it('notifies the client when Proxmox closes cleanly or abnormally', async () => {
    const cleanPeer = createPeer()
    const cleanSocket = await openPeer(cleanPeer)
    cleanSocket.emit('close', 1000, Buffer.alloc(0))
    expect(cleanPeer.closes).toEqual([{ code: 1000, reason: 'Proxmox cerró la conexión' }])
    expect(console.error).not.toHaveBeenCalled()
    cleanSocket.emit('close', 1006, Buffer.alloc(0))
    expect(cleanPeer.closes).toHaveLength(1)

    const abnormalPeer = createPeer()
    const abnormalSocket = await openPeer(abnormalPeer)
    abnormalSocket.emit('close', 1006, Buffer.alloc(0))
    expect(abnormalPeer.closes).toEqual([
      { code: 1011, reason: 'Proxmox cerró la conexión (1006)' }
    ])
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Proxmox cerró la conexión para qemu 106 en nodo pve: 1006'
    )
  })

  it('notifies the client when the Proxmox socket errors after open', async () => {
    const peer = createPeer()
    const socket = await openPeer(peer)

    socket.emit('error', new Error('connection reset'))

    expect(peer.closes).toEqual([{ code: 1011, reason: 'Error de conexión con Proxmox' }])
    expect(console.error).toHaveBeenCalledWith(
      '[vnc-ws] Error en la conexión con Proxmox para qemu 106 en nodo pve:',
      expect.any(Error)
    )
  })

  it('closes the Proxmox socket when the client closes or errors, and ignores unknown peers', async () => {
    const closePeer = createPeer()
    const closeSocket = await openPeer(closePeer)
    handlers.close(closePeer)
    handlers.close(closePeer)
    expect(closeSocket.closeCalls).toEqual([[]])

    const errorPeer = createPeer()
    const errorSocket = await openPeer(errorPeer)
    handlers.error(errorPeer)
    expect(errorSocket.closeCalls).toEqual([[]])

    expect(() => handlers.close(createPeer())).not.toThrow()
    expect(() => handlers.error(createPeer())).not.toThrow()
  })
})
