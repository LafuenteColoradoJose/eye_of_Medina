// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import MachinesPage from '../../app/pages/machines.vue'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listVMResources: vi.fn(),
  listPools: vi.fn(),
  listNodes: vi.fn(),
  updateMachineConfig: vi.fn(),
  deleteMachine: vi.fn(),
  cloneMachine: vi.fn(),
  addVmToPool: vi.fn(),
  setMachineStatus: vi.fn(),
  listStorages: vi.fn(),
  listStorageContent: vi.fn(),
  createQemu: vi.fn(),
  createLxc: vi.fn(),
  getUserPermissions: vi.fn()
}))

const auth = ref(true)
const isClusterAdmin = ref(true)
let hasPermissionMock = vi.fn(() => true)
let hasPermissionAnywhereMock = vi.fn(() => true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  isClusterAdmin,
  restoreSession: mocks.restoreSession,
  listVMResources: mocks.listVMResources,
  listPools: mocks.listPools,
  listNodes: mocks.listNodes,
  updateMachineConfig: mocks.updateMachineConfig,
  deleteMachine: mocks.deleteMachine,
  cloneMachine: mocks.cloneMachine,
  addVmToPool: mocks.addVmToPool,
  setMachineStatus: mocks.setMachineStatus,
  listStorages: mocks.listStorages,
  listStorageContent: mocks.listStorageContent,
  createQemu: mocks.createQemu,
  createLxc: mocks.createLxc,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleError = console.error
let alertMock: ReturnType<typeof vi.fn>
let confirmMock: ReturnType<typeof vi.fn>
let openMock: ReturnType<typeof vi.fn>

const machines = [
  { vmid: 100, name: 'web', node: 'pve1', type: 'qemu', status: 'running', pool: 'prod', uptime: 90000, cpu: 0.5, maxcpu: 2, mem: 1024, maxmem: 2048 },
  { vmid: 101, name: 'db', node: 'pve2', type: 'lxc', status: 'stopped', pool: 'prod', uptime: 0, cpu: 0, mem: 0, maxmem: 1024 },
  { vmid: 102, node: 'pve1', type: 'qemu', status: 'running', cpu: 0.1, maxcpu: 1, mem: 100, maxmem: 512 }
]

beforeEach(() => {
  vi.resetAllMocks()
  auth.value = true
  isClusterAdmin.value = true
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listVMResources.mockResolvedValue({ success: true, data: [...machines, { vmid: 900, type: 'node', node: 'pve1' }] })
  mocks.listPools.mockResolvedValue({ data: [{ poolid: 'prod' }, { poolid: 'dev' }] })
  mocks.listNodes.mockResolvedValue({ data: [{ node: 'pve1' }, { node: 'pve2' }] })
  mocks.setMachineStatus.mockResolvedValue({ success: true })
  mocks.updateMachineConfig.mockResolvedValue({ success: true })
  mocks.addVmToPool.mockResolvedValue({ success: true })
  mocks.deleteMachine.mockResolvedValue({ success: true })
  mocks.cloneMachine.mockResolvedValue({ success: true })
  mocks.createQemu.mockResolvedValue({ success: true })
  mocks.createLxc.mockResolvedValue({ success: true })
  mocks.listStorages.mockResolvedValue({
    success: true,
    data: [
      { storage: 'local', content: 'iso,vztmpl' },
      { storage: 'backup', content: 'backup' }
    ]
  })
  mocks.listStorageContent.mockResolvedValue({
    success: true,
    data: [{ volid: 'local:iso/ubuntu.iso', size: 2048 }]
  })
  alertMock = vi.fn()
  confirmMock = vi.fn(() => true)
  openMock = vi.fn()
  vi.stubGlobal('alert', alertMock)
  vi.stubGlobal('confirm', confirmMock)
  vi.stubGlobal('open', openMock)
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
  vi.restoreAllMocks()
})

describe('machines page', () => {
  it('loads machines, pools and nodes and filters by search/type/status/pool', async () => {
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listVMResources).toHaveBeenCalled()
    expect(mocks.listPools).toHaveBeenCalled()
    expect(mocks.listNodes).toHaveBeenCalled()
    expect(wrapper.text()).toContain('web')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).toContain('VM 102')
    expect(wrapper.text()).toContain('1d 1h')
    expect(wrapper.text()).not.toContain('900')

    const search = wrapper.find('input[placeholder="Buscar por nombre, ID o IP..."]')
    await search.setValue('db')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).not.toContain('web')
    await search.setValue('102')
    expect(wrapper.text()).toContain('VM 102')
    await search.setValue('pve2')
    expect(wrapper.text()).toContain('db')
    await search.setValue('missing')
    expect(wrapper.text()).toContain('No se encontraron máquinas')

    await search.setValue('')
    const selects = wrapper.findAll('select')
    await selects[0]!.setValue('lxc')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).not.toContain('web')

    await selects[0]!.setValue('all')
    await selects[1]!.setValue('stopped')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).not.toContain('web')

    await selects[1]!.setValue('all')
    await selects[2]!.setValue('none')
    expect(wrapper.text()).toContain('No se encontraron máquinas')

    await selects[2]!.setValue('prod')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).not.toContain('VM 102')
  })

  it('controls power state and opens consoles with permission checks', async () => {
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text() === 'Iniciar')!.trigger('click')
    await flushPromises()
    expect(mocks.setMachineStatus).toHaveBeenCalledWith('pve2', 'lxc', 101, 'start')

    await wrapper.findAll('button').find((button) => button.text() === 'Apagar')!.trigger('click')
    await flushPromises()
    expect(mocks.setMachineStatus).toHaveBeenCalledWith('pve1', 'qemu', 100, 'shutdown')

    await wrapper.find('button[title="Forzar Parada"]').trigger('click')
    await flushPromises()
    expect(mocks.setMachineStatus).toHaveBeenCalledWith('pve1', 'qemu', 100, 'stop')

    await wrapper.find('button[title="Abrir Consola"]').trigger('click')
    expect(openMock).toHaveBeenCalledWith(
      '/console/100?node=pve1&type=qemu',
      'console-100',
      'width=1024,height=768,resizable=yes,scrollbars=no'
    )

    hasPermissionMock.mockReturnValue(false)
    isClusterAdmin.value = false
    await wrapper.findAll('button').find((button) => button.text() === 'Iniciar')!.trigger('click')
    expect(alertMock).toHaveBeenCalledWith('No tienes permisos de energía sobre esta máquina.')
  })

  it('creates QEMU and LXC machines, loading storages and content', async () => {
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Nueva / Clonar'))!.trigger('click')
    expect(wrapper.text()).toContain('Crear Nueva Máquina')

    await wrapper.find('form').trigger('submit')
    expect(alertMock).toHaveBeenCalledWith('Datos incompletos')

    const form = () => wrapper.find('form')
    const selects = () => form().findAll('select')
    const inputs = () => form().findAll('input')

    await selects()[0]!.setValue('pve1')
    await flushPromises()
    expect(mocks.listStorages).toHaveBeenCalledWith('pve1')
    expect(form().text()).toContain('local (iso,vztmpl)')

    await selects()[3]!.setValue('local')
    await flushPromises()
    expect(mocks.listStorageContent).toHaveBeenCalledWith('pve1', 'local', 'iso')
    expect(form().text()).toContain('ubuntu.iso')

    await inputs()[0]!.setValue('105')
    await inputs()[1]!.setValue('newvm')
    await selects()[4]!.setValue('local:iso/ubuntu.iso')
    await form().trigger('submit')
    await flushPromises()

    expect(mocks.createQemu).toHaveBeenCalledWith('pve1', {
      vmid: 105,
      name: 'newvm',
      memory: 2048,
      cores: 2,
      pool: undefined,
      storage: 'local-lvm',
      cdrom: 'local:iso/ubuntu.iso',
      scsi0: 'local-lvm:32',
      net0: 'virtio,bridge=vmbr0'
    })
    expect(wrapper.text()).not.toContain('Crear Nueva Máquina')

    await wrapper.findAll('button').find((button) => button.text().includes('Nueva / Clonar'))!.trigger('click')
    await wrapper.find('form').findAll('select')[1]!.setValue('lxc')
    await wrapper.find('form').findAll('select')[0]!.setValue('pve1')
    await flushPromises()
    await wrapper.find('form').findAll('select')[3]!.setValue('local')
    await flushPromises()
    const lxcInputs = wrapper.find('form').findAll('input')
    await lxcInputs[0]!.setValue('106')
    await lxcInputs[1]!.setValue('newct')
    await wrapper.find('form').findAll('select')[4]!.setValue('local:iso/ubuntu.iso')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.createLxc).toHaveBeenCalledWith('pve1', {
      vmid: 106,
      name: 'newct',
      memory: 2048,
      cores: 2,
      pool: undefined,
      storage: 'local-lvm',
      ostemplate: 'local:iso/ubuntu.iso',
      rootfs: 'local-lvm:32',
      net0: 'name=eth0,bridge=vmbr0,ip=dhcp'
    })

    await wrapper.findAll('button').find((button) => button.text().includes('Nueva / Clonar'))!.trigger('click')
    await wrapper.find('form').findAll('select')[0]!.setValue('pve1')
    await wrapper.find('form').findAll('select')[1]!.setValue('qemu')
    const failInputs = wrapper.find('form').findAll('input')
    await failInputs[0]!.setValue('107')
    await failInputs[1]!.setValue('bad')
    mocks.createQemu.mockResolvedValueOnce({ success: false, message: 'no space' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: no space')
    expect(wrapper.text()).toContain('Crear Nueva Máquina')
  })

  it('clones machines and validates required ids', async () => {
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Nueva / Clonar'))!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Clonar')!.trigger('click')
    expect(wrapper.text()).toContain('Clonar Existente')

    await wrapper.find('form').trigger('submit')
    expect(mocks.cloneMachine).not.toHaveBeenCalled()

    const cloneInputs = wrapper.find('form').findAll('input')
    await wrapper.find('form').findAll('select')[0]!.setValue('pve1')
    await cloneInputs[0]!.setValue('100')
    await cloneInputs[1]!.setValue('clone')
    await cloneInputs[2]!.setValue('110')
    await wrapper.find('form').findAll('select')[2]!.setValue('dev')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.cloneMachine).toHaveBeenCalledWith('pve1', 'qemu', 100, {
      newid: 110,
      name: 'clone',
      pool: 'dev',
      target: null
    })
    expect(wrapper.text()).not.toContain('Clonar Existente')

    await wrapper.findAll('button').find((button) => button.text().includes('Nueva / Clonar'))!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Clonar')!.trigger('click')
    const failInputs = wrapper.find('form').findAll('input')
    await failInputs[0]!.setValue('100')
    await failInputs[1]!.setValue('clone')
    await failInputs[2]!.setValue('111')
    mocks.cloneMachine.mockResolvedValueOnce({ success: false, message: 'locked' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: locked')
  })

  it('edits machine config and deletes with confirmation', async () => {
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    await wrapper.find('button[title="Configuración"]').trigger('click')
    expect(wrapper.text()).toContain('Configurar Máquina')
    await wrapper.find('input[type="text"]').setValue('renamed')
    await wrapper.findAll('select').at(-1)!.setValue('dev')
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()

    expect(mocks.updateMachineConfig).toHaveBeenCalledWith('pve1', 'qemu', 100, { name: 'renamed' })
    expect(mocks.addVmToPool).toHaveBeenCalledWith('dev', 100)
    expect(wrapper.text()).not.toContain('Configurar Máquina')

    await wrapper.find('button[title="Configuración"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click')
    expect(wrapper.text()).not.toContain('Configurar Máquina')

    await wrapper.find('button[title="Configuración"]').trigger('click')
    confirmMock.mockReturnValueOnce(false)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    expect(mocks.deleteMachine).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(mocks.deleteMachine).toHaveBeenCalledWith('pve1', 'qemu', 100)
    expect(wrapper.text()).not.toContain('Configurar Máquina')
  })

  it('hides actions without permissions and does not load when unauthenticated', async () => {
    isClusterAdmin.value = false
    hasPermissionMock.mockReturnValue(false)
    auth.value = false
    const wrapper = await mountSuspended(MachinesPage)
    await flushPromises()

    expect(mocks.listVMResources).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Nueva / Clonar'))).toBe(false)

    auth.value = true
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Solo lectura')
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Configuración')).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Abrir Consola')).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.text() === 'Iniciar')).toBe(false)
  })

  it('polls machines every 5 seconds while mounted', async () => {
    vi.useFakeTimers()
    const wrapper = await mountSuspended(MachinesPage)
    await vi.advanceTimersByTimeAsync(0)
    await flushPromises()
    const calls = mocks.listVMResources.mock.calls.length

    await vi.advanceTimersByTimeAsync(5000)
    await flushPromises()
    expect(mocks.listVMResources.mock.calls.length).toBeGreaterThan(calls)

    wrapper.unmount()
    const afterUnmount = mocks.listVMResources.mock.calls.length
    await vi.advanceTimersByTimeAsync(10000)
    expect(mocks.listVMResources.mock.calls.length).toBe(afterUnmount)
    vi.useRealTimers()
  })
})
