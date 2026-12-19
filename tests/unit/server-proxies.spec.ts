// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll, afterEach } from 'vitest'

type TestEvent = {
  req: Request
  res: { status: number; statusText: string; headers: Headers }
}

const state = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  agentOptions: [] as unknown[]
}))

const setRuntimeConfig = (config: {
  proxmoxHost?: string
  publicProxmoxHost?: string
  allowInsecureTLS?: boolean
}) => {
  const runtime = useRuntimeConfig()
  runtime.proxmoxHost = config.proxmoxHost ?? ''
  runtime.public.proxmoxHost = config.publicProxmoxHost ?? ''
  runtime.allowInsecureTLS = config.allowInsecureTLS ?? false
}

vi.mock('../../server/utils/undici-fetch', () => ({
  undiciFetchClient: state.fetchMock
}))

vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>()
  class Agent {
    options: unknown
    constructor(options: unknown) {
      this.options = options
      state.agentOptions.push(options)
    }
  }
  return { ...actual, Agent }
})

const createEvent = (body: unknown = {}): TestEvent => ({
  req: new Request('http://localhost/api/proxmox', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }),
  res: { status: 200, statusText: 'OK', headers: new Headers() }
})

const originalConsoleError = console.error
let loginHandler: (event: TestEvent) => Promise<unknown>
let requestHandler: (event: TestEvent) => Promise<unknown>

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)

  loginHandler = (await import('../../server/api/proxmox/login.post')).default as typeof loginHandler
  requestHandler = (await import('../../server/api/proxmox/request.post')).default as typeof requestHandler
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.clearAllMocks()
  setRuntimeConfig({
    proxmoxHost: 'https://pve.cfg.example:8006',
    publicProxmoxHost: 'https://pve.public.example:8006',
    allowInsecureTLS: false
  })
  state.agentOptions = []
  state.fetchMock.mockResolvedValue({ data: { ok: true } })
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
})

describe('POST /api/proxmox/login handler', () => {
  it('proxies credentials as form data to the configured host and returns the response', async () => {
    const event = createEvent({
      username: 'root@pam',
      password: 'p@ss+word',
      host: 'https://pve.example:8006'
    })
    const response = { data: { ticket: 'ticket', CSRFPreventionToken: 'csrf' } }
    state.fetchMock.mockResolvedValueOnce(response)

    const result = await loginHandler(event)

    expect(result).toBe(response)
    expect(event.res.status).toBe(200)
    expect(state.fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = state.fetchMock.mock.calls[0]
    expect(url).toBe('https://pve.example:8006/api2/json/access/ticket')
    expect(options.method).toBe('POST')
    expect(options.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' })
    expect(options.body).toBeInstanceOf(URLSearchParams)
    expect((options.body as URLSearchParams).get('username')).toBe('root@pam')
    expect((options.body as URLSearchParams).get('password')).toBe('p@ss+word')
    expect(options.dispatcher).toBeUndefined()
  })

  it('falls back to runtimeConfig.proxmoxHost and then public.proxmoxHost when no host is sent', async () => {
    await loginHandler(createEvent({ username: 'root@pam', password: 'secret' }))
    expect(state.fetchMock.mock.calls[0][0]).toBe('https://pve.cfg.example:8006/api2/json/access/ticket')

    setRuntimeConfig({ publicProxmoxHost: 'https://pve.public.example:8006' })
    await loginHandler(createEvent({ username: 'root@pam', password: 'secret' }))
    expect(state.fetchMock.mock.calls[1][0]).toBe('https://pve.public.example:8006/api2/json/access/ticket')
  })

  it('returns 400 without calling undici when no host is configured', async () => {
    setRuntimeConfig({})
    const event = createEvent({ username: 'root@pam', password: 'secret' })

    const result = await loginHandler(event)

    expect(result).toEqual({ success: false, message: 'Host de Proxmox no configurado' })
    expect(event.res.status).toBe(400)
    expect(state.fetchMock).not.toHaveBeenCalled()
  })

  it('creates an insecure undici Agent only when allowInsecureTLS is enabled', async () => {
    const body = { username: 'root@pam', password: 'secret', host: 'https://pve.local:8006' }

    await loginHandler(createEvent(body))
    expect(state.fetchMock.mock.calls[0][1].dispatcher).toBeUndefined()
    expect(state.agentOptions).toHaveLength(0)

    setRuntimeConfig({ allowInsecureTLS: true })
    await loginHandler(createEvent(body))
    expect(state.agentOptions).toEqual([{ connect: { rejectUnauthorized: false } }])
    expect(state.fetchMock.mock.calls[1][1].dispatcher).toBeDefined()
  })

  it('maps an upstream HTTP error status and details to the handler response', async () => {
    const upstreamError = {
      message: 'authentication failure',
      response: { status: 401, statusMessage: 'Unauthorized' },
      data: { errors: { username: 'bad credentials' } }
    }
    state.fetchMock.mockRejectedValueOnce(upstreamError)
    const event = createEvent({
      username: 'root@pam',
      password: 'wrong',
      host: 'https://pve.example:8006'
    })

    const result = await loginHandler(event)

    expect(result).toEqual({
      success: false,
      message: 'authentication failure',
      details: { errors: { username: 'bad credentials' } }
    })
    expect(event.res.status).toBe(401)
    expect(console.error).toHaveBeenCalledWith('Error proxying to Proxmox:', upstreamError)
  })

  it('uses error.statusCode, falls back to response statusMessage and defaults to 502', async () => {
    const body = { username: 'root@pam', password: 'secret', host: 'https://pve.example:8006' }

    state.fetchMock.mockRejectedValueOnce({ statusCode: 503, response: { statusMessage: 'Upstream down' } })
    const event1 = createEvent(body)
    const first = await loginHandler(event1)
    expect(event1.res.status).toBe(503)
    expect(first).toEqual({ success: false, message: '[object Object]', details: 'Upstream down' })

    state.fetchMock.mockRejectedValueOnce('boom')
    const event2 = createEvent(body)
    const second = await loginHandler(event2)
    expect(event2.res.status).toBe(502)
    expect(second).toEqual({ success: false, message: 'boom' })
    expect(console.error).toHaveBeenCalledTimes(2)
  })
})

describe('POST /api/proxmox/request handler', () => {
  it('defaults to GET / and forwards to the configured host', async () => {
    const response = { data: { version: '9.1.1' } }
    state.fetchMock.mockResolvedValueOnce(response)

    const result = await requestHandler(createEvent({}))

    expect(result).toBe(response)
    const [url, options] = state.fetchMock.mock.calls[0]
    expect(url).toBe('https://pve.cfg.example:8006/api2/json/')
    expect(options.method).toBe('GET')
    expect(options.headers).toEqual({})
    expect(options.body).toBeUndefined()
    expect(options.dispatcher).toBeUndefined()
  })

  it('sends PVE tickets as encoded cookie and CSRF only for non-GET methods', async () => {
    const authToken = 'PVE:root@pam:123+abc'

    await requestHandler(createEvent({
      endpoint: '/version',
      host: 'https://pve.example:8006',
      authToken,
      csrfToken: 'csrf-1'
    }))
    expect(state.fetchMock.mock.calls[0][1].headers).toEqual({
      Cookie: `PVEAuthCookie=${encodeURIComponent(authToken)}`
    })

    await requestHandler(createEvent({
      endpoint: '/nodes/pve/qemu/100/status/start',
      method: 'post',
      host: 'https://pve.example:8006',
      authToken,
      csrfToken: 'csrf-1'
    }))
    expect(state.fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      headers: {
        Cookie: `PVEAuthCookie=${encodeURIComponent(authToken)}`,
        CSRFPreventionToken: 'csrf-1'
      }
    })
  })

  it('sends API tokens through Authorization and ignores CSRF tokens', async () => {
    await requestHandler(createEvent({
      endpoint: '/nodes/pve/qemu/100/config',
      method: 'put',
      host: 'https://pve.example:8006',
      authToken: 'PVEAPIToken=user@pve!token=secret',
      csrfToken: 'ignored'
    }))

    expect(state.fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'PUT',
      headers: { Authorization: 'PVEAPIToken=user@pve!token=secret' }
    })
    expect(state.fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Cookie')
    expect(state.fetchMock.mock.calls[0][1].headers).not.toHaveProperty('CSRFPreventionToken')
  })

  it('encodes plain object data as URLSearchParams for non-GET methods and skips nullish values', async () => {
    await requestHandler(createEvent({
      endpoint: '/nodes/pve/qemu/100/config',
      method: 'POST',
      host: 'https://pve.example:8006',
      data: { name: 'vm 1', vmid: 100, cores: 0, missing: undefined, empty: null }
    }))

    const options = state.fetchMock.mock.calls[0][1]
    expect(options.method).toBe('POST')
    expect(options.headers['Content-Type']).toBe('application/x-www-form-urlencoded')
    expect(options.body).toBeInstanceOf(URLSearchParams)
    expect((options.body as URLSearchParams).toString()).toBe('name=vm+1&vmid=100&cores=0')
  })

  it('passes string bodies through and ignores data on GET', async () => {
    await requestHandler(createEvent({
      endpoint: '/x',
      method: 'POST',
      host: 'https://pve.example:8006',
      data: 'raw=1'
    }))
    expect(state.fetchMock.mock.calls[0][1].body).toBe('raw=1')
    expect(state.fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Content-Type')

    await requestHandler(createEvent({
      endpoint: '/x',
      method: 'GET',
      host: 'https://pve.example:8006',
      data: { ignored: 1 }
    }))
    expect(state.fetchMock.mock.calls[1][1].body).toBeUndefined()
  })

  it('falls back to runtimeConfig host and rejects a missing host with 400', async () => {
    await requestHandler(createEvent({ endpoint: '/version' }))
    expect(state.fetchMock.mock.calls[0][0]).toBe('https://pve.cfg.example:8006/api2/json/version')

    setRuntimeConfig({ publicProxmoxHost: 'https://pve.public.example:8006' })
    await requestHandler(createEvent({ endpoint: '/version' }))
    expect(state.fetchMock.mock.calls[1][0]).toBe('https://pve.public.example:8006/api2/json/version')

    setRuntimeConfig({})
    const event = createEvent({ endpoint: '/version' })
    const result = await requestHandler(event)
    expect(result).toEqual({ success: false, message: 'Host de Proxmox no configurado' })
    expect(event.res.status).toBe(400)
    expect(state.fetchMock).toHaveBeenCalledTimes(2)
  })

  it('creates an insecure undici Agent only when allowInsecureTLS is enabled', async () => {
    const body = { endpoint: '/version', host: 'https://pve.local:8006' }

    await requestHandler(createEvent(body))
    expect(state.fetchMock.mock.calls[0][1].dispatcher).toBeUndefined()

    setRuntimeConfig({ allowInsecureTLS: true })
    await requestHandler(createEvent(body))
    expect(state.agentOptions).toEqual([{ connect: { rejectUnauthorized: false } }])
    expect(state.fetchMock.mock.calls[1][1].dispatcher).toBeDefined()
  })

  it('extracts Proxmox errors details, falls back to response statusMessage and defaults to 502', async () => {
    const body = {
      endpoint: '/nodes/pve/qemu/100/status/start',
      method: 'POST',
      host: 'https://pve.example:8006'
    }

    state.fetchMock.mockRejectedValueOnce({
      message: 'Permission check failed',
      response: { status: 403, statusMessage: 'Forbidden' },
      data: { errors: { vmid: 'missing permission' } }
    })
    const event1 = createEvent(body)
    const first = await requestHandler(event1)
    expect(event1.res.status).toBe(403)
    expect(first).toEqual({
      success: false,
      message: 'Permission check failed',
      details: { vmid: 'missing permission' }
    })

    state.fetchMock.mockRejectedValueOnce({
      statusCode: 500,
      data: { message: 'internal detail' }
    })
    const event2 = createEvent(body)
    const second = await requestHandler(event2)
    expect(event2.res.status).toBe(500)
    expect(second).toEqual({
      success: false,
      message: '[object Object]',
      details: { message: 'internal detail' }
    })

    state.fetchMock.mockRejectedValueOnce({
      response: { statusMessage: 'Bad Gateway' }
    })
    const event3 = createEvent(body)
    const third = await requestHandler(event3)
    expect(event3.res.status).toBe(502)
    expect(third).toEqual({ success: false, message: '[object Object]', details: 'Bad Gateway' })
    expect(console.error).toHaveBeenCalledTimes(3)
  })
})
