// @vitest-environment nuxt
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'

const state = vi.hoisted(() => ({
  undiciFetch: vi.fn()
}))

vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>()
  return { ...actual, fetch: state.undiciFetch }
})

type EventHandler = (event: unknown) => unknown

let ignoreMapsHandler: EventHandler
let loadRfb: () => Promise<unknown>
let echoDefinition: {
  description: string
  inputSchema: { message: { parse: (value: unknown) => unknown } }
  handler: (input: { message: string }) => Promise<unknown>
}

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (handler: EventHandler) => handler)
  vi.stubGlobal('getRequestURL', (event: { req?: Request; path?: string }) =>
    new URL(event.req?.url ?? `http://localhost${event.path ?? '/'}`))
  vi.stubGlobal('defineMcpTool', (definition: typeof echoDefinition) => definition)

  ignoreMapsHandler = (await import('../../server/middleware/ignore-maps')).default as EventHandler
  echoDefinition = (await import('../../server/mcp/tools/echo')).default as typeof echoDefinition
  loadRfb = (await import('../../app/utils/vnc')).loadRfb
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('ignore-maps middleware', () => {
  it('lets tile map requests pass without action', () => {
    const event = { req: new Request('http://localhost/map/tiles/1/2/3.png') }
    expect(ignoreMapsHandler(event)).toBeUndefined()
  })

  it('lets regular requests pass without action', () => {
    const event = { req: new Request('http://localhost/api/proxmox/login') }
    expect(ignoreMapsHandler(event)).toBeUndefined()
  })
})

describe('undici fetch client', () => {
  it('is created from the undici fetch implementation and performs JSON requests', async () => {
    state.undiciFetch.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    const { undiciFetchClient } = await import('../../server/utils/undici-fetch')

    const result = await undiciFetchClient<{ ok: boolean }>('https://pve.example:8006/api2/json/version', {
      headers: { Accept: 'application/json' }
    })

    expect(result).toEqual({ ok: true })
    expect(state.undiciFetch).toHaveBeenCalled()
    const [input, init] = state.undiciFetch.mock.calls[0]
    expect(String(input)).toContain('https://pve.example:8006/api2/json/version')
    const headers = new Headers((init as RequestInit | undefined)?.headers)
    expect(headers.get('accept')).toBe('application/json')
  })
})

describe('MCP echo tool', () => {
  it('exposes a zod message schema and echoes the message', async () => {
    expect(echoDefinition.description).toBe('Echo back a message')
    expect(echoDefinition.inputSchema.message.parse('hello')).toBe('hello')
    await expect(echoDefinition.handler({ message: 'hello' })).resolves.toEqual({
      content: [{ type: 'text', text: 'Echo: hello' }]
    })
  })
})

describe('VNC loader', () => {
  it('reports an error when the CDN bundle cannot be loaded in the test environment', async () => {
    await expect(loadRfb()).rejects.toBeTruthy()
  })

  it('keeps its source free from hardcoded credentials', () => {
    const source = readFileSync('app/utils/vnc.ts', 'utf8')
    expect(source).toContain('esm.sh/@novnc/novnc')
    expect(source).not.toMatch(/password\s*:\s*['"][^'"]+['"]/)
  })
})
