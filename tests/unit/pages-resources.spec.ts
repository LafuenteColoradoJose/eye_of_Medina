// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import ResourcesPage from '../../app/pages/resources.vue'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listVMResources: vi.fn(),
  listNodes: vi.fn(),
  proxmoxRequest: vi.fn(),
  getUserPermissions: vi.fn()
}))

const auth = ref(true)
let hasPermissionMock = vi.fn(() => true)
let hasPermissionAnywhereMock = vi.fn(() => true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  restoreSession: mocks.restoreSession,
  listVMResources: mocks.listVMResources,
  listNodes: mocks.listNodes,
  proxmoxRequest: mocks.proxmoxRequest,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleWarn = console.warn
const originalConsoleError = console.error

beforeEach(() => {
  vi.resetAllMocks()
  auth.value = true
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listVMResources.mockResolvedValue({
    success: true,
    data: [
      { id: 'node/pve1', type: 'node', node: 'pve1', status: 'online', cpu: 0.5, mem: 50, maxmem: 100 },
      { type: 'qemu', node: 'pve1', vmid: 100, name: 'web', status: 'running', cpu: 0.9, maxcpu: 2, mem: 10, maxmem: 20 },
      { type: 'lxc', node: 'pve1', vmid: 101, name: 'db', status: 'stopped', cpu: 0, mem: 0, maxmem: 10 },
      { type: 'qemu', node: 'pve3', vmid: 300, name: 'batch', status: 'running', cpu: 0.1, mem: 5, maxmem: 50 },
      { type: 'qemu', node: 'pve9', vmid: 200, name: 'orphan', status: 'running', cpu: 0.2, mem: 5, maxmem: 10 }
    ]
  })
  mocks.listNodes.mockResolvedValue({
    success: true,
    data: [
      { node: 'pve1', status: 'online' },
      { node: 'pve2', status: 'online' },
      { node: 'pve3', status: 'offline' },
      { node: 'pve4', status: 'online' }
    ]
  })
  mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
    if (endpoint === '/nodes/pve1/status') {
      return { success: true, data: { cpu: 0.2, memory: { used: 10, total: 100 }, uptime: 3600 } }
    }
    if (endpoint === '/nodes/pve2/status') {
      return { success: false }
    }
    if (endpoint === '/nodes/pve4/status') {
      return { success: true, data: { cpu: 0.5, memory: { used: 90, total: 100 }, uptime: 10 } }
    }
    return { success: false }
  })
  console.warn = vi.fn()
  console.error = vi.fn()
})

afterEach(() => {
  console.warn = originalConsoleWarn
  console.error = originalConsoleError
  vi.restoreAllMocks()
})

describe('resources page', () => {
  it('aggregates nodes and VMs, renders heat colors and warns on status failures', async () => {
    const wrapper = await mountSuspended(ResourcesPage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listVMResources).toHaveBeenCalled()
    expect(mocks.listNodes).toHaveBeenCalled()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes/pve1/status', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes/pve2/status', 'GET')
    expect(mocks.proxmoxRequest).not.toHaveBeenCalledWith('/nodes/pve3/status', 'GET')

    const text = wrapper.text()
    expect(text).toContain('pve1')
    expect(text).toContain('pve2')
    expect(text).toContain('pve3')
    expect(text).toContain('pve9')
    expect(text).toContain('web')
    expect(text).toContain('db')
    expect(text).toContain('batch')
    expect(text).toContain('orphan')
    expect(text).toContain('Sin máquinas desplegadas')
    expect(text).toContain('0 B')

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('Fallo status nodo pve2'),
      expect.objectContaining({ success: false })
    )

    const html = wrapper.html()
    // Running VMs use the heat scale, stopped ones are grayed out.
    expect(html).toContain('bg-rose-600')
    expect(html).toContain('bg-zinc-800')
    expect(html).toContain('opacity-30 grayscale')
    // Node load colors: low usage is emerald, mid usage amber.
    expect(html).toContain('text-emerald-500')
    expect(html).toContain('text-amber-500')
  })

  it('handles general fetch errors and keeps the page usable', async () => {
    mocks.listVMResources.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountSuspended(ResourcesPage)
    await flushPromises()

    expect(console.error).toHaveBeenCalledWith('Error general en fetchData:', expect.any(Error))
    expect(wrapper.text()).toContain('Mapa de Calor & Capacidad')
    expect(wrapper.text()).not.toContain('pve1')
  })

  it('falls back to VM capacity when host metrics are unavailable', async () => {
    mocks.listNodes.mockResolvedValueOnce({
      success: true,
      data: [{ node: 'pve1', status: 'offline' }]
    })
    mocks.listVMResources.mockResolvedValueOnce({
      success: true,
      data: [
        { type: 'qemu', node: 'pve1', vmid: 100, name: 'web', status: 'running', cpu: 0.3, mem: 25, maxmem: 50 }
      ]
    })
    const wrapper = await mountSuspended(ResourcesPage)
    await flushPromises()

    expect(mocks.proxmoxRequest).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('pve1')
    // 25 B of 50 B virtual capacity and 30% CPU (amber threshold).
    expect(wrapper.text()).toContain('25 B / 50 B')
    expect(wrapper.text()).toContain('30.0%')
    expect(wrapper.html()).toContain('text-amber-500')
  })

  it('refreshes metrics on demand', async () => {
    const wrapper = await mountSuspended(ResourcesPage)
    await flushPromises()
    expect(mocks.listVMResources).toHaveBeenCalledTimes(1)

    await wrapper.findAll('button').find((button) => button.text().includes('Actualizar Métricas'))!.trigger('click')
    await flushPromises()
    expect(mocks.listVMResources).toHaveBeenCalledTimes(2)
    expect(mocks.listNodes).toHaveBeenCalledTimes(2)
  })
})
