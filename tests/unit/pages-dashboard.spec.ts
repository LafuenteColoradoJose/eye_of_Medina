// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import DashboardPage from '../../app/pages/dashboard.vue'

vi.mock('vue3-apexcharts', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    __esModule: true,
    default: defineComponent({
      name: 'ApexChart',
      props: ['options', 'series', 'type', 'width', 'height'],
      setup: () => () => h('div', { class: 'apex-chart' })
    })
  }
})

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  proxmoxRequest: vi.fn(),
  getNodeNetworks: vi.fn(),
  listStorages: vi.fn(),
  getUserPermissions: vi.fn()
}))

const auth = ref(true)
const username = ref<string | null>('root@pam')
let hasPermissionMock = vi.fn(() => true)
let hasPermissionAnywhereMock = vi.fn(() => true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  username,
  restoreSession: mocks.restoreSession,
  proxmoxRequest: mocks.proxmoxRequest,
  getNodeNetworks: mocks.getNodeNetworks,
  listStorages: mocks.listStorages,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleError = console.error

const baseNodes = [
  { node: 'pve1', status: 'online', cpu: 0.2, mem: 20, maxmem: 100, maxcpu: 4 },
  { node: 'pve2', status: 'online', cpu: 0.5, mem: 80, maxmem: 100, maxcpu: 4 },
  { node: 'pve3', status: 'offline', cpu: 0, mem: 0, maxmem: 0 }
]

const baseVms = [
  { vmid: 100, name: 'web', node: 'pve1', type: 'qemu', status: 'running', cpu: 0.5, maxcpu: 2, mem: 10, maxmem: 20, pool: 'web' },
  { vmid: 101, name: 'db', node: 'pve2', type: 'lxc', status: 'running', cpu: 0.2, maxcpu: 1, mem: 5, maxmem: 10, pool: 'db' },
  { vmid: 102, node: 'pve1', type: 'qemu', status: 'stopped', cpu: 0, maxcpu: 1, mem: 0, maxmem: 10, pool: 'web' }
]

function mockDashboardData() {
  mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
    if (endpoint === '/cluster/resources?type=vm') return { success: true, data: baseVms }
    if (endpoint === '/pools') return { success: true, data: [{ poolid: 'web' }, { poolid: 'db' }] }
    if (endpoint === '/nodes') return { success: true, data: baseNodes }
    return { success: false }
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  auth.value = true
  username.value = 'root@pam'
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mockDashboardData()
  mocks.getNodeNetworks.mockImplementation(async (node: string) => {
    if (node === 'pve1') {
      return {
        success: true,
        data: [
          { address: '10.0.0.1', active: 1 },
          { address6: 'fe80::1', active: 1 },
          { address: '10.0.0.2', active: 0 }
        ]
      }
    }
    return { success: true, data: [{ address: '10.0.1.1', active: 1 }] }
  })
  mocks.listStorages.mockImplementation(async (node: string) => {
    if (node === 'pve1') {
      return { success: true, data: [{ storage: 'local', active: 1, shared: 0, total: 100, used: 50 }] }
    }
    return { success: true, data: [{ storage: 'shared', active: 1, shared: 1, total: 100, used: 100 }] }
  })
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('dashboard page', () => {
  it('loads cluster data and renders KPIs, nodes, pools and top consumers', async () => {
    const wrapper = await mountSuspended(DashboardPage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/cluster/resources?type=vm', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes', 'GET')
    expect(mocks.getNodeNetworks).toHaveBeenCalledWith('pve1')
    expect(mocks.getNodeNetworks).toHaveBeenCalledWith('pve2')
    expect(mocks.getNodeNetworks).not.toHaveBeenCalledWith('pve3')
    expect(mocks.listStorages).toHaveBeenCalledWith('pve1')
    expect(mocks.listStorages).toHaveBeenCalledWith('pve2')

    const text = wrapper.text()
    expect(text).toContain('Conectado como')
    expect(text).toContain('root@pam')
    expect(text).toContain('23.3%') // average node CPU
    expect(text).toContain('50.0%') // cluster RAM
    expect(text).toContain('web')
    expect(text).toContain('db')
    expect(text).toContain('VM 102')
    expect(text).toContain('pve1')
    expect(text).toContain('pve2')
    expect(text).toContain('pve3')
    expect(text).toContain('3') // IP zones (2 + 1)
    expect(text).toContain('50%')
    expect(wrapper.find('.apex-chart').exists()).toBe(true)
  })

  it('surfaces partial and critical loading errors', async () => {
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/cluster/resources?type=vm') return { success: true, data: baseVms }
      if (endpoint === '/pools') return { success: false }
      if (endpoint === '/nodes') return { success: true, data: baseNodes }
      return { success: false }
    })
    const wrapper = await mountSuspended(DashboardPage)
    await flushPromises()
    expect(wrapper.text()).toContain('Algunos datos no se pudieron cargar parcial o totalmente.')

    mocks.proxmoxRequest.mockRejectedValue(new Error('down'))
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.error).toHaveBeenCalledWith(expect.any(Error))
    expect(wrapper.text()).toContain('Error crítico cargando el dashboard.')
  })

  it('switches consumer modes and aggregates pools with Otros', async () => {
    const manyVms = Array.from({ length: 8 }, (_, i) => ({
      vmid: 200 + i,
      name: `vm${i}`,
      node: 'pve1',
      type: 'qemu',
      status: 'running',
      cpu: 0.1 * (i + 1),
      maxcpu: 1,
      mem: 10,
      maxmem: 100,
      pool: i < 6 ? `pool${i}` : undefined
    }))
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/cluster/resources?type=vm') return { success: true, data: manyVms }
      if (endpoint === '/pools') return { success: true, data: [] }
      if (endpoint === '/nodes') return { success: true, data: baseNodes }
      return { success: false }
    })
    const wrapper = await mountSuspended(DashboardPage)
    await flushPromises()

    expect(wrapper.text()).toContain('Otros')
    expect(wrapper.text()).toContain('Sin pool')
    expect(wrapper.text()).toContain('pool0')

    const modeButtons = wrapper.findAll('button').filter((b) => ['vm', 'pool', 'cluster'].includes(b.text()))
    await modeButtons[1]!.trigger('click')
    expect(wrapper.text()).toContain('% del Pool')
    await modeButtons[2]!.trigger('click')
    expect(wrapper.text()).toContain('% del Cluster')
    await modeButtons[0]!.trigger('click')
    expect(wrapper.text()).toContain('% Asignado')
  })

  it('polls node and network metrics every 3 seconds and stops on unmount', async () => {
    vi.useFakeTimers()
    let netin = 0
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/cluster/resources?type=vm') {
        netin += 1_000_000
        return {
          success: true,
          data: baseVms.map((vm) => ({ ...vm, netin, netout: 0 }))
        }
      }
      if (endpoint === '/pools') return { success: true, data: [] }
      if (endpoint === '/nodes') return { success: true, data: baseNodes }
      return { success: false }
    })

    const wrapper = await mountSuspended(DashboardPage)
    await vi.advanceTimersByTimeAsync(0)
    await flushPromises()

    const callsBefore = mocks.proxmoxRequest.mock.calls.length
    await vi.advanceTimersByTimeAsync(3000)
    await vi.advanceTimersByTimeAsync(3000)
    await flushPromises()

    expect(mocks.proxmoxRequest.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(wrapper.text()).toContain('Mbps')

    wrapper.unmount()
    const callsAfterUnmount = mocks.proxmoxRequest.mock.calls.length
    await vi.advanceTimersByTimeAsync(6000)
    expect(mocks.proxmoxRequest.mock.calls.length).toBe(callsAfterUnmount)
  })

  it('skips polling while unauthenticated and loads when auth becomes true', async () => {
    auth.value = false
    const wrapper = await mountSuspended(DashboardPage)
    await flushPromises()
    expect(mocks.proxmoxRequest).not.toHaveBeenCalled()

    auth.value = true
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes', 'GET')
    expect(wrapper.text()).toContain('pve1')
  })
})
