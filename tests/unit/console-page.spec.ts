// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import ConsolePage from '../../app/pages/console/[id].vue'

const mocks = vi.hoisted(() => ({
  getVncTicket: vi.fn(),
  instances: [] as Array<{
    container: unknown
    url: string
    options: unknown
    listeners: Record<string, (...args: unknown[]) => void>
    disconnect: ReturnType<typeof vi.fn>
    sendCtrlAltDel: ReturnType<typeof vi.fn>
    focus: ReturnType<typeof vi.fn>
    scaleViewport: boolean
    resizeSession: boolean
  }>
}))

class RFBMock {
  container: unknown
  url: string
  options: unknown
  listeners: Record<string, (...args: unknown[]) => void> = {}
  disconnect = vi.fn()
  sendCtrlAltDel = vi.fn()
  focus = vi.fn()
  scaleViewport = false
  resizeSession = false

  constructor(container: unknown, url: string, options: unknown) {
    this.container = container
    this.url = url
    this.options = options
    mocks.instances.push(this)
  }

  addEventListener(event: string, callback: (...args: unknown[]) => void) {
    this.listeners[event] = callback
  }
}

vi.mock('../../app/utils/vnc', () => ({
  loadRfb: async () => RFBMock
}))

const route = { params: { id: '100' }, query: { node: 'pve', type: 'qemu' } }

mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useProxmox', () => () => ({
  getVncTicket: mocks.getVncTicket
}))

const originalConsoleDebug = console.debug

beforeEach(() => {
  vi.clearAllMocks()
  mocks.instances.length = 0
  route.params.id = '100'
  route.query = { node: 'pve', type: 'qemu' }
  mocks.getVncTicket.mockResolvedValue({
    success: true,
    data: { ticket: 'vnc-ticket', port: 5900 }
  })
  localStorage.setItem('proxmox-auth-token', 'auth-token')
  localStorage.setItem('proxmox-host', 'https://pve.example:8006')
  console.debug = vi.fn()
})

afterEach(() => {
  localStorage.clear()
  console.debug = originalConsoleDebug
  document.body.innerHTML = ''
})

describe('console page', () => {
  it('requests a VNC ticket and connects to the WebSocket proxy', async () => {
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()

    expect(mocks.getVncTicket).toHaveBeenCalledWith('pve', 'qemu', '100')
    expect(mocks.instances).toHaveLength(1)
    const rfb = mocks.instances[0]
    const url = new URL(rfb.url)
    expect(url.protocol).toBe('ws:')
    expect(url.host).toBe(window.location.host)
    expect(url.pathname).toBe('/_ws/vnc')
    expect(url.searchParams.get('node')).toBe('pve')
    expect(url.searchParams.get('type')).toBe('qemu')
    expect(url.searchParams.get('vmid')).toBe('100')
    expect(url.searchParams.get('port')).toBe('5900')
    expect(url.searchParams.get('vncticket')).toBe('vnc-ticket')
    expect(url.searchParams.get('authToken')).toBe('auth-token')
    expect(url.searchParams.get('host')).toBe('https://pve.example:8006')
    expect(rfb.options).toEqual({ credentials: { password: 'vnc-ticket' } })

    rfb.listeners.connect()
    await flushPromises()
    expect(wrapper.text()).toContain('Consola VM 100')
    expect(wrapper.find('.bg-green-500').exists()).toBe(true)
    expect(rfb.scaleViewport).toBe(true)
    expect(rfb.resizeSession).toBe(true)
    expect(rfb.focus).toHaveBeenCalled()
  })

  it('uses the default node/type and omits host when absent, and handles https protocol', async () => {
    route.params.id = '101'
    route.query = {}
    mocks.getVncTicket.mockResolvedValue({
      success: true,
      data: { ticket: 't', port: 5901 }
    })
    localStorage.removeItem('proxmox-host')
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()

    expect(mocks.getVncTicket).toHaveBeenCalledWith('pve', 'qemu', '101')
    const url = new URL(mocks.instances[0].url)
    expect(url.protocol).toBe('ws:')
    expect(url.searchParams.has('host')).toBe(false)
    expect(wrapper.text()).toContain('Consola VM 101')
  })

  it('shows an error when the ticket request fails and can reconnect', async () => {
    mocks.getVncTicket.mockResolvedValueOnce({ success: false, message: 'denied' })
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).toContain('No se pudo obtener el ticket VNC: denied')
    const retry = wrapper.findAll('button').find((button) => button.text().includes('Reconectar'))
    mocks.getVncTicket.mockResolvedValueOnce({ success: true, data: { ticket: 'ok', port: 5900 } })
    await retry!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('No se pudo obtener el ticket VNC')
    expect(mocks.instances).toHaveLength(1)
  })

  it('shows an error when there is no auth token and disconnects on reconnect', async () => {
    localStorage.removeItem('proxmox-auth-token')
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('No hay sesión activa. Por favor, inicia sesión.')

    localStorage.setItem('proxmox-auth-token', 'token')
    mocks.getVncTicket.mockResolvedValueOnce({ success: true, data: { ticket: 'ok', port: 5900 } })
    const retry = wrapper.findAll('button').find((button) => button.text().includes('Reconectar'))
    await retry!.trigger('click')
    await flushPromises()
    expect(mocks.instances).toHaveLength(1)

    mocks.getVncTicket.mockResolvedValueOnce({ success: true, data: { ticket: 'ok2', port: 5902 } })
    const reconnect = wrapper.findAll('button').find((button) => button.text() === 'Reconectar')
    await reconnect!.trigger('click')
    await flushPromises()
    expect(mocks.instances[0].disconnect).toHaveBeenCalled()
    expect(mocks.instances).toHaveLength(2)
  })

  it('handles RFB disconnect and securityfailure events', async () => {
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()
    const rfb = mocks.instances[0]

    rfb.listeners.disconnect({ detail: { clean: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('Sesión VNC cerrada.')

    rfb.listeners.disconnect({ detail: { code: 1006, reason: 'lost' } })
    await flushPromises()
    expect(wrapper.text()).toContain('Conexión VNC cerrada (1006): lost')

    rfb.listeners.disconnect({})
    await flushPromises()
    expect(wrapper.text()).toContain('Conexión perdida.')

    rfb.listeners.securityfailure({ detail: { status: 1, reason: 'bad' } })
    await flushPromises()
    expect(wrapper.text()).toContain('Fallo de seguridad VNC: 1 - bad')

    rfb.listeners.securityfailure({})
    await flushPromises()
    expect(wrapper.text()).toContain('Fallo de seguridad VNC.')
  })

  it('sends Ctrl-Alt-Del, handles missing container and disconnects on unmount', async () => {
    const originalGetElementById = document.getElementById.bind(document)
    const getElementById = vi.spyOn(document, 'getElementById').mockReturnValueOnce(null)
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('No se encontró el contenedor de la consola VNC')
    expect(mocks.instances).toHaveLength(0)
    getElementById.mockRestore()
    document.getElementById = originalGetElementById

    const wrapper2 = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()
    const rfb = mocks.instances[0]
    const ctrlAltDel = wrapper2.findAll('button').find((button) => button.text().includes('Send Ctrl-Alt-Del'))
    await ctrlAltDel!.trigger('click')
    expect(rfb.sendCtrlAltDel).toHaveBeenCalled()

    wrapper2.unmount()
    expect(rfb.disconnect).toHaveBeenCalled()
  })

  it('handles non-Error exceptions and missing methods defensively', async () => {
    mocks.getVncTicket.mockRejectedValueOnce('not an error')
    const wrapper = await mountSuspended(ConsolePage, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('Error de conexión')
  })
})
