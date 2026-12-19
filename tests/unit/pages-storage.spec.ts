// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import StoragePage from '../../app/pages/storage.vue'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listNodes: vi.fn(),
  listStorages: vi.fn(),
  listStorageContent: vi.fn(),
  downloadUrlToStorage: vi.fn(),
  getUserPermissions: vi.fn()
}))

const auth = ref(true)
let hasPermissionMock = vi.fn(() => true)
let hasPermissionAnywhereMock = vi.fn(() => true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  restoreSession: mocks.restoreSession,
  listNodes: mocks.listNodes,
  listStorages: mocks.listStorages,
  listStorageContent: mocks.listStorageContent,
  downloadUrlToStorage: mocks.downloadUrlToStorage,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleError = console.error
let alertMock: ReturnType<typeof vi.fn>

const storages = [
  { storage: 'local-lvm', type: 'lvmthin', content: 'images,rootdir', active: 1, total: 100, used: 95 },
  { storage: 'local', type: 'dir', content: 'iso,vztmpl', active: 1, total: 1000, used: 100 },
  { storage: 'backup', type: 'dir', content: 'backup', active: 1, total: 1000, used: 800 },
  { storage: 'disabled', type: 'dir', content: 'iso', active: 0, total: 1000, used: 0 }
]

beforeEach(() => {
  vi.resetAllMocks()
  auth.value = true
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listNodes.mockResolvedValue({
    success: true,
    data: [
      { node: 'pve1', status: 'online' },
      { node: 'pve2', status: 'online' },
      { node: 'pve3', status: 'offline' }
    ]
  })
  mocks.listStorages.mockResolvedValue({ success: true, data: storages })
  mocks.listStorageContent.mockResolvedValue({
    success: true,
    data: [
      { volid: 'local:iso/ubuntu.iso', format: 'iso', size: 2048 },
      { volid: 'local:iso/debian.iso', format: 'iso', size: 1024 }
    ]
  })
  mocks.downloadUrlToStorage.mockResolvedValue({ success: true })
  alertMock = vi.fn()
  vi.stubGlobal('alert', alertMock)
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
  vi.restoreAllMocks()
})

describe('storage page', () => {
  it('loads online nodes, auto-selects local storage and lists content', async () => {
    const wrapper = await mountSuspended(StoragePage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listNodes).toHaveBeenCalled()
    expect(mocks.listStorages).toHaveBeenCalledWith('pve1')
    expect(mocks.listStorageContent).toHaveBeenCalledWith('pve1', 'local', 'iso')

    const text = wrapper.text()
    expect(text).toContain('local')
    expect(text).toContain('local-lvm')
    expect(text).toContain('backup')
    expect(text).not.toContain('disabled')
    expect(text).toContain('ubuntu.iso')
    expect(text).toContain('debian.iso')
    expect(text).toContain('2 KB')

    await wrapper.find('select').setValue('pve2')
    await flushPromises()
    expect(mocks.listStorages).toHaveBeenCalledWith('pve2')
  })

  it('shows empty states when there are no online nodes or storages', async () => {
    mocks.listNodes.mockResolvedValueOnce({
      success: true,
      data: [{ node: 'pve2', status: 'offline' }]
    })
    const wrapper = await mountSuspended(StoragePage)
    await flushPromises()
    expect(wrapper.text()).toContain('Selecciona un disco para ver su contenido')
    expect(mocks.listStorages).not.toHaveBeenCalled()
    wrapper.unmount()

    mocks.listNodes.mockResolvedValueOnce({
      success: true,
      data: [{ node: 'pve1', status: 'online' }]
    })
    mocks.listStorages.mockResolvedValueOnce({ success: true, data: [] })
    const emptyWrapper = await mountSuspended(StoragePage)
    await flushPromises()
    expect(emptyWrapper.text()).toContain('No se encontraron almacenamientos')
  })

  it('switches content tabs based on storage support', async () => {
    mocks.listStorages.mockResolvedValueOnce({
      success: true,
      data: [
        { storage: 'templates', type: 'dir', content: 'vztmpl', active: 1, total: 10, used: 1 },
        { storage: 'disks', type: 'lvmthin', content: 'images', active: 1, total: 10, used: 1 },
        { storage: 'backup', type: 'dir', content: 'backup', active: 1, total: 10, used: 1 }
      ]
    })
    const wrapper = await mountSuspended(StoragePage)
    await flushPromises()

    // First storage alphabetically is 'backup', which supports no browsable content.
    expect(mocks.listStorageContent).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Este almacenamiento no soporta iso')

    const clickStorage = async (name: string) => {
      const button = wrapper.findAll('button').find((b) => b.text().includes(name))!
      await button.trigger('click')
      await flushPromises()
    }

    await clickStorage('templates')
    expect(mocks.listStorageContent).toHaveBeenLastCalledWith('pve1', 'templates', 'vztmpl')

    await clickStorage('disks')
    expect(mocks.listStorageContent).toHaveBeenLastCalledWith('pve1', 'disks', 'images')

    await clickStorage('backup')
    expect(wrapper.text()).toContain('Este almacenamiento no soporta images')
    expect(wrapper.text()).toContain('Carpeta vacía')

    await wrapper.findAll('button').find((button) => button.text() === 'Plantillas CT')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Este almacenamiento no soporta vztmpl')

    await clickStorage('templates')
    await wrapper.findAll('button').find((button) => button.text() === 'Archivos ISO')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Este almacenamiento no soporta iso')
  })

  it('downloads an image from URL handling success, failures and exceptions', async () => {
    const wrapper = await mountSuspended(StoragePage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Descargar desde URL'))!.trigger('click')
    expect(wrapper.text()).toContain('Descargar a local')

    await wrapper.findAll('button').find((button) => button.text().includes('Iniciar Descarga'))!.trigger('click')
    expect(mocks.downloadUrlToStorage).not.toHaveBeenCalled()

    const urlInput = wrapper.find('input[placeholder^="https://releases.ubuntu.com"]')
    const nameInput = wrapper.find('input[placeholder="ubuntu-22.04.iso"]')
    await urlInput.setValue('https://example.com/ubuntu.iso')
    await nameInput.setValue('ubuntu.iso')
    await wrapper.findAll('button').find((button) => button.text().includes('Iniciar Descarga'))!.trigger('click')
    await flushPromises()

    expect(mocks.downloadUrlToStorage).toHaveBeenCalledWith(
      'pve1',
      'local',
      'https://example.com/ubuntu.iso',
      'ubuntu.iso',
      'iso'
    )
    expect(alertMock).toHaveBeenCalledWith('¡Descarga iniciada! Puedes ver el progreso en el panel de Tareas.')
    expect(wrapper.text()).not.toContain('Descargar a local')

    await wrapper.findAll('button').find((button) => button.text().includes('Descargar desde URL'))!.trigger('click')
    await wrapper.find('input[placeholder^="https://releases.ubuntu.com"]').setValue('https://example.com/bad.iso')
    await wrapper.find('input[placeholder="ubuntu-22.04.iso"]').setValue('bad.iso')
    mocks.downloadUrlToStorage.mockResolvedValueOnce({ success: false, message: 'quota' })
    await wrapper.findAll('button').find((button) => button.text().includes('Iniciar Descarga'))!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error al iniciar descarga: quota')

    mocks.downloadUrlToStorage.mockRejectedValueOnce(new Error('network'))
    await wrapper.findAll('button').find((button) => button.text().includes('Iniciar Descarga'))!.trigger('click')
    await flushPromises()
    expect(console.error).toHaveBeenCalled()
    expect(alertMock).toHaveBeenLastCalledWith('Exception: Error: network')
  })

  it('does nothing when unauthenticated', async () => {
    auth.value = false
    const wrapper = await mountSuspended(StoragePage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listNodes).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Selecciona un disco para ver su contenido')
  })
})
