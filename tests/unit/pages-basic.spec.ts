// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { useRouter } from '#imports'
import IndexPage from '../../app/pages/index.vue'
import NetworksPage from '../../app/pages/networks.vue'
import DefaultLayout from '../../app/layouts/default.vue'
import { useUI } from '../../app/composables/useUI'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listNodes: vi.fn(),
  listVMResources: vi.fn(),
  getNodeNetworks: vi.fn(),
  login: vi.fn(),
  getUserPermissions: vi.fn()
}))

const state = {
  isAuthenticated: ref(false),
  isClusterAdmin: ref(false),
  username: ref<string | null>(null),
  authToken: ref<string | null>(null)
}

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: state.isAuthenticated,
  isClusterAdmin: state.isClusterAdmin,
  username: state.username,
  authToken: state.authToken,
  restoreSession: mocks.restoreSession,
  listNodes: mocks.listNodes,
  listVMResources: mocks.listVMResources,
  getNodeNetworks: mocks.getNodeNetworks,
  login: mocks.login,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: () => true,
  hasPermissionAnywhere: () => true
}))

const originalConsoleError = console.error
const originalConsoleWarn = console.warn

beforeEach(() => {
  vi.clearAllMocks()
  state.isAuthenticated.value = false
  state.isClusterAdmin.value = false
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listNodes.mockResolvedValue({ success: false })
  mocks.listVMResources.mockResolvedValue({ success: false })
  mocks.getNodeNetworks.mockResolvedValue({ success: true, data: [] })
  console.error = vi.fn()
  console.warn = vi.fn()
  useUI().closeTasksDrawer()
})

afterEach(() => {
  console.error = originalConsoleError
  console.warn = originalConsoleWarn
  vi.restoreAllMocks()
})

describe('index page', () => {
  it('renders the login form and does not redirect unauthenticated visitors', async () => {
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    const wrapper = await mountSuspended(IndexPage, {
      global: { stubs: { Login: { template: '<div class="login-stub" />' } } }
    })
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(wrapper.find('.login-stub').exists()).toBe(true)
    expect(wrapper.text()).toContain('Welcome to Eye of Medina')
    expect(replace.mock.calls.some(([path]) => path === '/dashboard')).toBe(false)
  })

  it('redirects immediately when the session is already authenticated', async () => {
    state.isAuthenticated.value = true
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await mountSuspended(IndexPage, {
      global: { stubs: { Login: true } }
    })
    await flushPromises()

    expect(replace).toHaveBeenCalledWith('/dashboard')
  })

  it('redirects when authentication becomes available later', async () => {
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await mountSuspended(IndexPage, {
      global: { stubs: { Login: true } }
    })
    await flushPromises()
    replace.mockClear()

    state.isAuthenticated.value = true
    await nextTick()
    await flushPromises()
    expect(replace).toHaveBeenCalledWith('/dashboard')
  })
})

describe('networks page', () => {
  const listStub = {
    name: 'NetworkList',
    props: ['networks', 'loading'],
    template: '<div class="network-list-stub" />'
  }
  const topologyStub = {
    name: 'NetworkTopology',
    props: ['targetNode'],
    template: '<div class="network-topology-stub" />'
  }
  const global = { stubs: { NetworkList: listStub, NetworkTopology: topologyStub } }

  it('loads nodes, selects the first online node, loads networks and refreshes', async () => {
    state.isAuthenticated.value = true
    mocks.listNodes.mockResolvedValue({
      success: true,
      data: [
        { node: 'pve2', status: 'offline' },
        { node: 'pve1', status: 'online' }
      ]
    })
    mocks.getNodeNetworks.mockResolvedValue({
      success: true,
      data: [{ iface: 'vmbr0', type: 'bridge', active: true }]
    })

    const wrapper = await mountSuspended(NetworksPage, { global })
    await flushPromises()
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listNodes).toHaveBeenCalled()
    expect(mocks.getNodeNetworks).toHaveBeenCalledWith('pve1')
    const list = wrapper.findComponent(listStub)
    expect(list.props('loading')).toBe(false)
    expect(list.props('networks')).toEqual([{ iface: 'vmbr0', type: 'bridge', active: true }])
    expect(wrapper.text()).toContain('Gestión de Red')

    const callsBeforeRefresh = mocks.getNodeNetworks.mock.calls.length
    const refresh = wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))
    await refresh!.trigger('click')
    await flushPromises()
    expect(mocks.getNodeNetworks).toHaveBeenCalledTimes(callsBeforeRefresh + 1)
  })

  it('falls back to VM resources when listing nodes fails and reloads on node change', async () => {
    state.isAuthenticated.value = true
    mocks.listNodes.mockResolvedValue({ success: false })
    mocks.listVMResources.mockResolvedValue({
      success: true,
      data: [
        { node: 'pve1', type: 'qemu' },
        { node: 'pve2', type: 'qemu' },
        { node: 'pve1', type: 'lxc' }
      ]
    })
    mocks.getNodeNetworks.mockImplementation(async (node: string) => ({
      success: true,
      data: [{ iface: `vmbr-${node}`, type: 'bridge', active: true }]
    }))

    const wrapper = await mountSuspended(NetworksPage, { global })
    await flushPromises()
    await flushPromises()

    expect(console.warn).toHaveBeenCalledWith('Fallback al listar recursos para obtener nodos...')
    expect(mocks.listVMResources).toHaveBeenCalled()
    expect(mocks.getNodeNetworks).toHaveBeenCalledWith('pve1')

    await wrapper.find('select').setValue('pve2')
    await flushPromises()
    expect(mocks.getNodeNetworks).toHaveBeenLastCalledWith('pve2')
    expect(wrapper.findComponent(listStub).props('networks')).toEqual([
      { iface: 'vmbr-pve2', type: 'bridge', active: true }
    ])
  })

  it('switches to the topology tab and handles network fetch errors', async () => {
    state.isAuthenticated.value = true
    mocks.listNodes.mockResolvedValue({ success: true, data: [{ node: 'pve1', status: 'online' }] })
    mocks.getNodeNetworks.mockRejectedValue(new Error('network failure'))

    const wrapper = await mountSuspended(NetworksPage, { global })
    await flushPromises()
    await flushPromises()

    expect(console.error).toHaveBeenCalledWith(expect.any(Error))
    expect(wrapper.findComponent(listStub).props('networks')).toEqual([])

    const topologyButton = wrapper.findAll('button').find((button) => button.text().includes('Mapa de Topología'))
    await topologyButton!.trigger('click')
    await nextTick()
    expect(wrapper.findComponent(topologyStub).props('targetNode')).toBe('pve1')
  })

  it('logs a fatal error when fetchNodes throws', async () => {
    state.isAuthenticated.value = true
    mocks.listNodes.mockRejectedValue(new Error('boom'))

    await mountSuspended(NetworksPage, { global })
    await flushPromises()

    expect(console.error).toHaveBeenCalledWith('Error fatal cargando nodos:', expect.any(Error))
  })
})

describe('default layout', () => {
  it('renders nav, slot content and controls the tasks drawer through useUI', async () => {
    useUI().openTasksDrawer()
    const drawerStub = {
      name: 'TasksDrawer',
      props: ['isOpen'],
      emits: ['close'],
      template: '<div class="drawer-stub" :data-open="String(isOpen)" @click="$emit(\'close\')" />'
    }
    const wrapper = await mountSuspended(DefaultLayout, {
      slots: { default: '<p class="page-slot">Contenido</p>' },
      global: { stubs: { Nav: { template: '<nav class="nav-stub" />' }, TasksDrawer: drawerStub } }
    })

    expect(wrapper.find('.nav-stub').exists()).toBe(true)
    expect(wrapper.find('.page-slot').text()).toBe('Contenido')
    expect(wrapper.find('.drawer-stub').attributes('data-open')).toBe('true')

    await wrapper.find('.drawer-stub').trigger('click')
    expect(useUI().isTasksDrawerOpen.value).toBe(false)
    expect(wrapper.find('.drawer-stub').attributes('data-open')).toBe('false')
  })
})
