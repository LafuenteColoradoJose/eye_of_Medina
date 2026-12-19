// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { useRouter } from '#imports'
import RealtimeChart from '../../app/components/RealtimeChart.vue'
import TasksDrawer from '../../app/components/TasksDrawer.vue'
import NetworkList from '../../app/components/networks/NetworkList.vue'
import NetworkTopology from '../../app/components/networks/NetworkTopology.vue'
import Nav from '../../app/components/nav.vue'

const mocks = vi.hoisted(() => ({
  getClusterLog: vi.fn(),
  getNodeTasks: vi.fn(),
  listNodes: vi.fn(),
  listVMResources: vi.fn(),
  getNodeNetworks: vi.fn(),
  proxmoxRequest: vi.fn(),
  logout: vi.fn(),
  openTasksDrawer: vi.fn(),
  fitView: vi.fn(),
  state: {
    username: 'alice@pve',
    isClusterAdmin: false,
    isAuthenticated: true,
    permissions: {} as Record<string, boolean>
  }
}))

const { state } = mocks

mockNuxtImport('useProxmox', () => () => ({
  username: { value: state.username },
  isClusterAdmin: { value: state.isClusterAdmin },
  isAuthenticated: { value: state.isAuthenticated },
  logout: mocks.logout,
  getClusterLog: mocks.getClusterLog,
  getNodeTasks: mocks.getNodeTasks,
  listNodes: mocks.listNodes,
  listVMResources: mocks.listVMResources,
  getNodeNetworks: mocks.getNodeNetworks,
  proxmoxRequest: mocks.proxmoxRequest,
  hasPermissionAnywhere: (permission: string) => Boolean(state.permissions[permission])
}))

mockNuxtImport('useUI', () => () => ({
  openTasksDrawer: mocks.openTasksDrawer
}))

mockNuxtImport('useRoute', () => () => ({ fullPath: '/' }))

vi.mock('vue3-apexcharts', () => ({
  default: {
    name: 'ApexChartMock',
    props: ['type', 'height', 'options', 'series'],
    template: '<div class="apex-chart-mock" />'
  }
}))

vi.mock('@vue-flow/core', () => ({
  VueFlow: {
    name: 'VueFlowMock',
    props: ['nodes', 'edges'],
    template: '<div class="vue-flow-mock"><slot /></div>'
  },
  useVueFlow: () => ({ fitView: mocks.fitView }),
  Position: { Left: 'left', Right: 'right' }
}))

vi.mock('@vue-flow/background', () => ({
  Background: { name: 'BackgroundMock', template: '<div />' }
}))
vi.mock('@vue-flow/controls', () => ({
  Controls: { name: 'ControlsMock', template: '<div />' }
}))
vi.mock('@vue-flow/minimap', () => ({
  MiniMap: { name: 'MiniMapMock', template: '<div />' }
}))

beforeEach(() => {
  vi.clearAllMocks()
  state.username = 'alice@pve'
  state.isClusterAdmin = false
  state.isAuthenticated = true
  state.permissions = {}
  mocks.fitView.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('RealtimeChart', () => {
  it('renders a numeric series and updates when the data point changes', async () => {
    const wrapper = await mountSuspended(RealtimeChart, {
      props: { title: 'CPU', dataPoint: 10, maxPoints: 3, type: 'line', height: 150 }
    })
    await flushPromises()

    const chart = wrapper.findComponent({ name: 'ApexChartMock' })
    expect(chart.exists()).toBe(true)
    expect(chart.props('type')).toBe('line')
    expect(chart.props('height')).toBe(150)
    expect(chart.props('series')).toEqual([
      { name: 'CPU', data: expect.any(Array) }
    ])
    expect((chart.props('series') as Array<{ data: unknown[] }>)[0].data).toHaveLength(3)

    await wrapper.setProps({ dataPoint: 20 })
    await flushPromises()

    const series = wrapper.findComponent({ name: 'ApexChartMock' }).props('series') as Array<{ data: Array<{ y: number }> }>
    expect(series[0].data.at(-1)?.y).toBe(20)
  })

  it('supports multi-series object data and renders legend labels/colors', async () => {
    const wrapper = await mountSuspended(RealtimeChart, {
      props: {
        dataPoint: { cpu: 12, ram: 34 },
        color: ['#ff0000', '#00ff00'],
        maxPoints: 2
      }
    })
    await flushPromises()

    expect(wrapper.text()).toContain('cpu')
    expect(wrapper.text()).toContain('ram')
    const chart = wrapper.findComponent({ name: 'ApexChartMock' })
    expect(chart.props('series')).toHaveLength(2)
    expect(chart.props('options')).toMatchObject({
      colors: ['#ff0000', '#00ff00'],
      fill: { type: 'gradient' }
    })

    await wrapper.setProps({ dataPoint: { cpu: 20, ram: 40, disk: 55 } })
    await flushPromises()
    const series = wrapper.findComponent({ name: 'ApexChartMock' }).props('series') as Array<{ name: string }>
    expect(series.map((item) => item.name)).toEqual(['cpu', 'disk', 'ram'])
    expect(series[0].name).toBe('cpu')
  })

  it('uses default color and palette for object data with a single color', async () => {
    const wrapper = await mountSuspended(RealtimeChart, {
      props: { dataPoint: { cpu: 1 }, color: '#123456' }
    })
    await flushPromises()

    const options = wrapper.findComponent({ name: 'ApexChartMock' }).props('options') as { colors: string[] }
    expect(options.colors[0]).toBe('#123456')
    expect(options.colors.length).toBeGreaterThan(1)
  })
})

describe('TasksDrawer', () => {
  const mountOpenDrawer = async () => {
    const wrapper = await mountSuspended(TasksDrawer, { props: { isOpen: false } })
    await wrapper.setProps({ isOpen: true })
    await flushPromises()
    return wrapper
  }

  it('loads cluster tasks for admins, renders statuses and emits close', async () => {
    state.isClusterAdmin = true
    mocks.getClusterLog.mockResolvedValueOnce({
      success: true,
      data: [
        { upid: 'u1', starttime: 1700000000, endtime: 1700000100, status: 'OK', type: 'vzdump', id: '100', user: 'root@pam', node: 'pve' },
        { upid: 'u2', starttime: 1700000200, endtime: 1700000250, status: 'Error: failed', type: 'qmstart', id: '101', user: 'alice@pve', node: 'pve' },
        { upid: 'u3', starttime: 1700000300, endtime: 1700000350, status: 'stopped', type: 'qmstop', id: '102', user: 'root@pam', node: 'pve' },
        { upid: 'u4', starttime: 1700000400, status: 'running', type: 'qmstart', id: '103', user: 'root@pam', node: 'pve' }
      ]
    })
    const wrapper = await mountSuspended(TasksDrawer, { props: { isOpen: false } })
    expect(wrapper.find('.fixed').exists()).toBe(true)

    await wrapper.setProps({ isOpen: true })
    await flushPromises()

    expect(mocks.getClusterLog).toHaveBeenCalledWith(50)
    expect(wrapper.text()).toContain('Registro de Tareas')
    expect(wrapper.text()).toContain('vzdump')
    expect(wrapper.text()).toContain(': 100')
    expect(wrapper.text()).toContain('OK')
    expect(wrapper.text()).toContain('Running')
    expect(wrapper.text()).toContain('Error: failed')
    expect(wrapper.text()).toContain('alice@pve')
    expect(wrapper.find('.text-red-500').exists()).toBe(true)
    expect(wrapper.find('.text-green-500').exists()).toBe(true)
    expect(wrapper.find('.text-blue-500').exists()).toBe(true)

    await wrapper.find('.absolute.inset-0').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(2)
  })

  it('falls back to node tasks for non-admins, filters by username and sorts by starttime', async () => {
    state.isClusterAdmin = false
    state.username = 'alice@pve'
    mocks.listNodes.mockResolvedValueOnce({
      success: true,
      data: [{ node: 'pve1' }, { node: 'pve2' }]
    })
    mocks.getNodeTasks
      .mockResolvedValueOnce({ success: true, data: [{ upid: 'a', starttime: 100, status: 'OK', type: 'alphaTask' }] })
      .mockResolvedValueOnce({
        success: true,
        data: [
          { upid: 'b', starttime: 300, status: 'running', type: 'betaTask' },
          { upid: 'c', starttime: 200, status: 'OK', type: 'gammaTask' }
        ]
      })
    const wrapper = await mountOpenDrawer()

    expect(mocks.getClusterLog).not.toHaveBeenCalled()
    expect(mocks.getNodeTasks).toHaveBeenNthCalledWith(1, 'pve1', 50, 'alice@pve')
    expect(mocks.getNodeTasks).toHaveBeenNthCalledWith(2, 'pve2', 50, 'alice@pve')
    const taskText = wrapper.text()
    expect(taskText.indexOf('betaTask')).toBeLessThan(taskText.indexOf('gammaTask'))
    expect(taskText.indexOf('gammaTask')).toBeLessThan(taskText.indexOf('alphaTask'))
  })

  it('falls back to nodes when cluster log fails and handles empty/failed node responses', async () => {
    state.isClusterAdmin = true
    mocks.getClusterLog.mockResolvedValueOnce({ success: false })
    mocks.listNodes.mockResolvedValueOnce({ success: true, data: [{ node: 'pve' }] })
    mocks.getNodeTasks.mockResolvedValueOnce({ success: false })
    const wrapper = await mountOpenDrawer()
    expect(mocks.getClusterLog).toHaveBeenCalled()
    expect(mocks.listNodes).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Registro de Tareas')
  })

  it('does not crash when listNodes fails or returns broken data', async () => {
    mocks.listNodes.mockResolvedValueOnce({ success: false })
    const wrapper = await mountOpenDrawer()
    expect(wrapper.text()).toContain('Registro de Tareas')
  })

  it('refreshes every 5 seconds while open and clears the interval on close/unmount', async () => {
    vi.useFakeTimers()
    state.isClusterAdmin = true
    mocks.getClusterLog.mockResolvedValue({ success: true, data: [] })
    const wrapper = await mountSuspended(TasksDrawer, { props: { isOpen: false } })
    await wrapper.setProps({ isOpen: true })
    await flushPromises()
    expect(mocks.getClusterLog).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5000)
    await flushPromises()
    expect(mocks.getClusterLog).toHaveBeenCalledTimes(2)

    await wrapper.setProps({ isOpen: false })
    await vi.advanceTimersByTimeAsync(5000)
    await flushPromises()
    expect(mocks.getClusterLog).toHaveBeenCalledTimes(2)

    await wrapper.setProps({ isOpen: true })
    await flushPromises()
    expect(mocks.getClusterLog).toHaveBeenCalledTimes(3)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.getClusterLog).toHaveBeenCalledTimes(3)
  })
})

describe('NetworkList', () => {
  it('shows the loading spinner while loading with no networks', async () => {
    const wrapper = await mountSuspended(NetworkList, {
      props: { networks: [], loading: true }
    })
    expect(wrapper.find('.animate-spin').exists()).toBe(true)
  })

  it('renders IP interfaces, physical paths, L2 interfaces and supports clipboard copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    const alertMock = vi.fn()
    vi.stubGlobal('alert', alertMock)
    const wrapper = await mountSuspended(NetworkList, {
      props: {
        loading: false,
        networks: [
          { iface: 'vmbr0', type: 'bridge', active: true, address: '10.0.0.1/24', gateway: '10.0.0.254', bridge_ports: 'eno1 bond0', comments: 'LAN' },
          { iface: 'eno1', type: 'eth', active: true },
          { iface: 'bond0', type: 'bond', active: false, slaves: 'eno2' },
          { iface: 'eno2', type: 'eth', active: false },
          { iface: 'eth9', type: 'eth', active: false, address6: 'fd00::1/64' },
          { iface: 'tap100i0', type: 'veth', active: false, cidr: '10.0.0.2/24' },
          { iface: 'unused', type: 'bridge', active: false }
        ]
      }
    })

    expect(wrapper.text()).toContain('Zonas de Red & Direccionamiento (L3)')
    expect(wrapper.text()).toContain('LAN')
    expect(wrapper.text()).toContain('vmbr0')
    expect(wrapper.text()).toContain('10.0.0.1')
    expect(wrapper.text()).toContain('v4')
    expect(wrapper.text()).toContain('v6')
    expect(wrapper.text()).toContain('Gw: 10.0.0.254')
    expect(wrapper.text()).toContain('Ruta')
    expect(wrapper.text()).toContain('eno2')
    expect(wrapper.text()).toContain('Infraestructura de Red (L2/L1)')
    expect(wrapper.text()).toContain('Puertos')
    expect(wrapper.text()).toContain('Enlace activo')
    expect(wrapper.text()).toContain('Desconectado')
    expect(wrapper.text()).toContain('Virtual / Internal')

    const copyCard = wrapper.findAll('.cursor-pointer').find((card) => card.text().includes('10.0.0.1') && !card.text().includes('fd00'))
    expect(copyCard).toBeDefined()
    await copyCard!.trigger('click')
    expect(writeText).toHaveBeenCalledWith('10.0.0.1')
    expect(alertMock).toHaveBeenCalledWith('IP copiada: 10.0.0.1')
  })

  it('logs clipboard errors and handles IPv4 addresses without CIDR', async () => {
    const error = new Error('denied')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(error) }
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = await mountSuspended(NetworkList, {
      props: {
        loading: false,
        networks: [
          { iface: 'vmbr1', type: 'bridge', active: true, address: '192.168.1.10', cidr: '192.168.1.0/24' }
        ]
      }
    })

    await wrapper.find('.cursor-pointer').trigger('click')
    await flushPromises()
    expect(consoleError).toHaveBeenCalledWith('Failed to copy', error)
  })
})

describe('NetworkTopology', () => {
  const interfaces = [
    { iface: 'vmbr0', type: 'bridge' },
    { iface: 'vmbr1', type: 'OVSBridge' }
  ]
  const vms = [
    { vmid: '100', name: 'web', status: 'running', type: 'qemu', node: 'pve' },
    { vmid: '101', name: 'db', status: 'stopped', type: 'lxc', node: 'pve' },
    { vmid: '102', name: 'other', status: 'running', type: 'qemu', node: 'other' }
  ]

  const setupTopology = async (search?: string, hideOffline?: boolean) => {
    mocks.getNodeNetworks.mockResolvedValue({ success: true, data: interfaces })
    mocks.listVMResources.mockResolvedValue({ success: true, data: vms })
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => ({
      success: true,
      data: endpoint.includes('/100/')
        ? { net0: 'virtio=AA:BB,bridge=vmbr0' }
        : endpoint.includes('/101/')
          ? { net0: 'name=eth0,bridge=vmbr1' }
          : {}
    }))
    const wrapper = await mountSuspended(NetworkTopology, {
      props: { targetNode: 'pve' }
    })
    await flushPromises()
    await flushPromises()
    if (search !== undefined) {
      await wrapper.find('input[type="text"]').setValue(search)
      await flushPromises()
    }
    if (hideOffline !== undefined) {
      await wrapper.find('input[type="checkbox"]').setValue(hideOffline)
      await flushPromises()
    }
    return wrapper
  }

  it('builds bridges and VMs topology on mount and supports expanding a bridge', async () => {
    const wrapper = await setupTopology()
    const flow = wrapper.findComponent({ name: 'VueFlowMock' })
    const nodes = flow.props('nodes') as Array<{ id: string; label?: string; data?: Record<string, unknown> }>
    const edges = flow.props('edges') as Array<{ id: string; source: string; target: string; animated?: boolean }>

    expect(mocks.getNodeNetworks).toHaveBeenCalledWith('pve')
    expect(mocks.listVMResources).toHaveBeenCalled()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes/pve/qemu/100/config', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/nodes/pve/lxc/101/config', 'GET')
    expect(nodes.map((n) => n.id)).toEqual(['uplink', 'vmbr0', 'vmbr1'])
    expect(nodes[1].label).toContain('[+]')
    expect(nodes[1].label).toContain('1/1 activas')
    expect(edges.map((e) => e.source)).toEqual(['uplink', 'uplink'])

    flow.vm.$emit('node-click', { node: { data: { isBridge: true, bridgeId: 'vmbr0' } } })
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 80))
    const expandedNodes = (wrapper.findComponent({ name: 'VueFlowMock' }).props('nodes') as Array<{ id: string }>)
    expect(expandedNodes.some((n) => n.id === 'vm-100')).toBe(true)
    expect(expandedNodes.find((n) => n.id === 'vmbr0')?.label).toContain('[-]')
    expect(mocks.fitView).toHaveBeenCalled()
  })

  it('filters VMs by search query, hideOffline and applies expansion on search', async () => {
    const wrapper = await setupTopology('web')
    const nodes = wrapper.findComponent({ name: 'VueFlowMock' }).props('nodes') as Array<{ id: string; label?: string }>
    expect(nodes.some((n) => n.id === 'vm-100')).toBe(true)
    expect(nodes.some((n) => n.id === 'vm-101')).toBe(false)
    expect(nodes.find((n) => n.id === 'vmbr0')?.label).toContain('[-]')

    const wrapper2 = await setupTopology(undefined, true)
    const nodes2 = wrapper2.findComponent({ name: 'VueFlowMock' }).props('nodes') as Array<{ id: string; label?: string }>
    expect(nodes2.find((n) => n.id === 'vmbr0')?.label).toContain('1/1 activas')
  })

  it('shows loading and handles failed requests plus targetNode watcher', async () => {
    let resolveNetworks: (value: unknown) => void = () => {}
    mocks.getNodeNetworks.mockReturnValueOnce(new Promise((resolve) => {
      resolveNetworks = resolve
    }))
    mocks.listVMResources.mockResolvedValueOnce({ success: false })
    mocks.getNodeNetworks.mockResolvedValueOnce({ success: false })
    const wrapper = await mountSuspended(NetworkTopology, { props: { targetNode: 'pve' } })
    expect(wrapper.text()).toContain('Generando mapa...')

    resolveNetworks({ success: false })
    await flushPromises()
    await flushPromises()
    expect(wrapper.text()).not.toContain('Generando mapa...')
    const nodes = wrapper.findComponent({ name: 'VueFlowMock' }).props('nodes') as Array<{ id: string }>
    expect(nodes.map((n) => n.id)).toEqual(['uplink'])

    await wrapper.setProps({ targetNode: 'pve2' })
    await flushPromises()
    expect(mocks.getNodeNetworks).toHaveBeenLastCalledWith('pve2')
  })

  it('logs errors thrown while building topology', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getNodeNetworks.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountSuspended(NetworkTopology, { props: { targetNode: 'pve' } })
    await flushPromises()
    expect(consoleError).toHaveBeenCalledWith('Topology Error:', expect.any(Error))
    expect(wrapper.findComponent({ name: 'VueFlowMock' }).props('nodes')).toEqual([])
  })

  it('does nothing without a target node', async () => {
    const wrapper = await mountSuspended(NetworkTopology, { props: { targetNode: '' } })
    await flushPromises()
    expect(mocks.getNodeNetworks).not.toHaveBeenCalled()
    expect(wrapper.findComponent({ name: 'VueFlowMock' }).exists()).toBe(true)
  })
})

describe('nav', () => {
  it('hides menu items when unauthenticated and shows dashboard only for regular users', async () => {
    state.isAuthenticated = false
    let wrapper = await mountSuspended(Nav)
    expect(wrapper.findAll('li')).toHaveLength(0)

    state.isAuthenticated = true
    wrapper = await mountSuspended(Nav)
    expect(wrapper.text()).toContain('Dashboard')
    expect(wrapper.text()).not.toContain('Máquinas')
    expect(wrapper.findAll('li')).toHaveLength(1)
  })

  it('shows menu items according to permissions and all items for cluster admins', async () => {
    state.permissions = {
      'VM.Audit': true,
      'Sys.Audit': true,
      'Datastore.Audit': true,
      'User.Modify': true,
      'Group.Allocate': true,
      'Permissions.Modify': true,
      'Pool.Audit': true
    }
    let wrapper = await mountSuspended(Nav)
    const labels = wrapper.findAll('li').map((item) => item.text())
    expect(labels.join(' ')).toContain('Máquinas')
    expect(labels.join(' ')).toContain('Redes')
    expect(labels.join(' ')).toContain('Métricas & Calor')
    expect(labels.join(' ')).toContain('Pools')
    expect(labels.join(' ')).toContain('Almacenamiento')
    expect(labels.join(' ')).toContain('Usuarios')
    expect(labels.join(' ')).toContain('Grupos')
    expect(labels.join(' ')).toContain('Roles')
    expect(labels.join(' ')).toContain('ACLs')
    expect(labels.join(' ')).toContain('Árbol Permisos')

    state.isClusterAdmin = true
    state.permissions = {}
    wrapper = await mountSuspended(Nav)
    expect(wrapper.findAll('li')).toHaveLength(11)
  })

  it('opens tasks, toggles theme, logs out and reflects saved/system theme', async () => {
    const routerPush = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
    localStorage.setItem('theme', 'dark')
    const wrapper = await mountSuspended(Nav)
    const root = document.documentElement
    expect(root.classList.contains('dark')).toBe(true)
    expect(wrapper.text()).toContain('Modo Claro')

    const tasksButton = wrapper.find('button[title="Tareas Recientes"]')
    await tasksButton.trigger('click')
    expect(mocks.openTasksDrawer).toHaveBeenCalled()

    const themeButton = wrapper.findAll('button').find((b) => b.text().includes('Modo Claro'))
    await themeButton!.trigger('click')
    expect(root.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem('theme')).toBe('light')
    expect(wrapper.text()).toContain('Modo Oscuro')

    await themeButton!.trigger('click')
    expect(root.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('theme')).toBe('dark')

    const logoutButton = wrapper.findAll('button').find((b) => b.text().includes('Salir'))
    await logoutButton!.trigger('click')
    expect(mocks.logout).toHaveBeenCalled()
    expect(routerPush).toHaveBeenCalledWith('/')
    localStorage.removeItem('theme')
  })

  it('uses the system dark preference when no theme is stored', async () => {
    localStorage.removeItem('theme')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true })
    })
    const wrapper = await mountSuspended(Nav)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(wrapper.text()).toContain('Modo Claro')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false })
    })
  })
})
