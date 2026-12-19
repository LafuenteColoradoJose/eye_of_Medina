// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import GroupsPage from '../../app/pages/groups.vue'
import PoolsPage from '../../app/pages/pools.vue'
import RolesPage from '../../app/pages/roles.vue'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listGroups: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  proxmoxRequest: vi.fn(),
  listRoles: vi.fn(),
  createRole: vi.fn(),
  deleteRole: vi.fn(),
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
  listGroups: mocks.listGroups,
  createGroup: mocks.createGroup,
  updateGroup: mocks.updateGroup,
  deleteGroup: mocks.deleteGroup,
  proxmoxRequest: mocks.proxmoxRequest,
  listRoles: mocks.listRoles,
  createRole: mocks.createRole,
  deleteRole: mocks.deleteRole,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleWarn = console.warn
const originalConsoleError = console.error
let alertMock: ReturnType<typeof vi.fn>
let confirmMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  auth.value = true
  isClusterAdmin.value = true
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listGroups.mockResolvedValue({
    success: true,
    data: [
      { groupid: 'devs', comment: 'Developers' },
      { groupid: 'ops', comment: 'Operations' }
    ]
  })
  mocks.createGroup.mockResolvedValue({ success: true })
  mocks.updateGroup.mockResolvedValue({ success: true })
  mocks.deleteGroup.mockResolvedValue({ success: true })
  mocks.listRoles.mockResolvedValue({
    success: true,
    data: [
      { roleid: 'Auditor', privs: 'VM.Audit,Sys.Audit' },
      { roleid: 'Operator', privs: '' }
    ]
  })
  mocks.createRole.mockResolvedValue({ success: true })
  mocks.deleteRole.mockResolvedValue({ success: true })
  mocks.proxmoxRequest.mockResolvedValue({ success: true, data: [] })
  alertMock = vi.fn()
  confirmMock = vi.fn(() => true)
  vi.stubGlobal('alert', alertMock)
  vi.stubGlobal('confirm', confirmMock)
  console.warn = vi.fn()
  console.error = vi.fn()
})

afterEach(() => {
  console.warn = originalConsoleWarn
  console.error = originalConsoleError
  vi.restoreAllMocks()
})

describe('groups page', () => {
  it('loads groups, filters by id/comment and handles load errors', async () => {
    const wrapper = await mountSuspended(GroupsPage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listGroups).toHaveBeenCalled()
    expect(wrapper.text()).toContain('devs')
    expect(wrapper.text()).toContain('Developers')
    expect(wrapper.text()).toContain('2')

    const search = wrapper.find('input[placeholder="Buscar grupos..."]')
    await search.setValue('dev')
    expect(wrapper.text()).toContain('devs')
    expect(wrapper.text()).not.toContain('ops')
    await search.setValue('operations')
    expect(wrapper.text()).toContain('ops')
    await search.setValue('missing')
    expect(wrapper.text()).toContain('No se encontraron grupos')

    mocks.listGroups.mockRejectedValueOnce(new Error('unavailable'))
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.warn).toHaveBeenCalledWith('Cannot load groups', expect.any(Error))
  })

  it('creates groups with validation and handles success/failure', async () => {
    const wrapper = await mountSuspended(GroupsPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Nuevo Grupo'))!.trigger('click')
    expect(wrapper.text()).toContain('Nuevo Grupo')
    await wrapper.find('form').trigger('submit')
    expect(alertMock).toHaveBeenCalledWith('GroupID es requerido')

    const idInput = wrapper.find('form input')
    const commentInput = wrapper.find('form textarea')
    await idInput.setValue('students')
    await commentInput.setValue('Student group')
    mocks.listGroups.mockResolvedValueOnce({
      success: true,
      data: [{ groupid: 'students', comment: 'Student group' }]
    })
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.createGroup).toHaveBeenCalledWith('students', 'Student group')
    expect(wrapper.text()).toContain('students')
    expect(wrapper.find('form').exists()).toBe(false)

    await wrapper.findAll('button').find((button) => button.text().includes('Nuevo Grupo'))!.trigger('click')
    await wrapper.find('form input').setValue('bad')
    mocks.createGroup.mockResolvedValueOnce({ success: false, message: 'exists' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenCalledWith('Error: exists')
    expect(wrapper.find('form').exists()).toBe(true)

    mocks.createGroup.mockResolvedValueOnce({ success: false })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: {"success":false}')
  })

  it('edits groups and handles update failures/cancel', async () => {
    const wrapper = await mountSuspended(GroupsPage)
    await flushPromises()

    await wrapper.find('button[title="Editar"]').trigger('click')
    expect(wrapper.text()).toContain('Editar Grupo')
    const editTextarea = wrapper.find('textarea')
    await editTextarea.setValue('Updated comment')
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(mocks.updateGroup).toHaveBeenCalledWith('devs', { comment: 'Updated comment' })
    expect(wrapper.text()).not.toContain('Editar Grupo')

    await wrapper.find('button[title="Editar"]').trigger('click')
    mocks.updateGroup.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: {"success":false}')

    await wrapper.find('button[title="Editar"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click')
    expect(wrapper.text()).not.toContain('Editar Grupo')
  })

  it('deletes groups with confirmation and handles failures', async () => {
    const wrapper = await mountSuspended(GroupsPage)
    await flushPromises()

    await wrapper.find('button[title="Editar"]').trigger('click')
    const deleteButton = wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!
    confirmMock.mockReturnValueOnce(false)
    await deleteButton.trigger('click')
    expect(mocks.deleteGroup).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    await deleteButton.trigger('click')
    await flushPromises()
    expect(mocks.deleteGroup).toHaveBeenCalledWith('devs')
    expect(wrapper.text()).not.toContain('Editar Grupo')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(true)
    mocks.deleteGroup.mockResolvedValueOnce({ success: false, message: 'protected' })
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: protected')
  })

  it('hides creation controls without permissions and reloads when auth becomes true', async () => {
    isClusterAdmin.value = false
    hasPermissionMock = vi.fn(() => false)
    auth.value = false
    const wrapper = await mountSuspended(GroupsPage)
    await flushPromises()

    expect(mocks.listGroups).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Nuevo Grupo'))).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Editar')).toBe(false)

    auth.value = true
    await flushPromises()
    expect(mocks.listGroups).toHaveBeenCalled()
    expect(wrapper.text()).toContain('ops')
  })
})

describe('pools page', () => {
  const pools = [
    { poolid: 'web', comment: 'Web servers' },
    { poolid: 'db', comment: 'Databases' }
  ]

  beforeEach(() => {
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string, method = 'GET') => {
      if (endpoint === '/pools' && method === 'GET') return { success: true, data: pools }
      if (endpoint === '/pools' && method === 'POST') return { success: true }
      if (endpoint.startsWith('/pools/') && method === 'PUT') return { success: true }
      if (endpoint.startsWith('/pools/') && method === 'DELETE') return { success: true }
      return { success: false }
    })
  })

  it('loads and filters pools, including empty/error responses', async () => {
    const wrapper = await mountSuspended(PoolsPage)
    await flushPromises()

    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools', 'GET')
    expect(wrapper.text()).toContain('web')
    expect(wrapper.text()).toContain('Web servers')

    const search = wrapper.find('input[placeholder="Buscar pools..."]')
    await search.setValue('data')
    expect(wrapper.text()).toContain('db')
    expect(wrapper.text()).not.toContain('web')
    await search.setValue('none')
    expect(wrapper.text()).toContain('No se encontraron pools')

    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.warn).toHaveBeenCalledWith('Cannot load pools', { success: false })

    mocks.proxmoxRequest.mockRejectedValueOnce(new Error('offline'))
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.error).toHaveBeenCalledWith('Error loading pools (auth?)', expect.any(Error))
  })

  it('creates pools with validation, success and failure', async () => {
    const wrapper = await mountSuspended(PoolsPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Crear Pool'))!.trigger('click')
    await wrapper.find('form').trigger('submit')
    expect(alertMock).toHaveBeenCalledWith('Pool ID requerido')

    await wrapper.find('form input').setValue('prod')
    await wrapper.find('form textarea').setValue('Production')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools', 'POST', undefined, {
      poolid: 'prod',
      comment: 'Production'
    })
    expect(wrapper.text()).not.toContain('Crear Nuevo Pool')

    await wrapper.findAll('button').find((button) => button.text().includes('Crear Pool'))!.trigger('click')
    await wrapper.find('form input').setValue('dup')
    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false, message: 'duplicate' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error creando pool: duplicate')
    expect(wrapper.text()).toContain('Crear Nuevo Pool')

    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error creando pool: {"success":false}')
  })

  it('edits and deletes pools with validation and failures', async () => {
    const wrapper = await mountSuspended(PoolsPage)
    await flushPromises()

    await wrapper.find('button[title="Editar"]').trigger('click')
    expect(wrapper.text()).toContain('Editar Pool')
    await wrapper.find('textarea').setValue('Edited')
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools/web', 'PUT', undefined, { comment: 'Edited' })
    expect(wrapper.text()).not.toContain('Editar Pool')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(false)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    expect(mocks.proxmoxRequest).not.toHaveBeenCalledWith('/pools/web', 'DELETE')

    confirmMock.mockReturnValueOnce(true)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools/web', 'DELETE')
    expect(wrapper.text()).not.toContain('Editar Pool')

    await wrapper.find('button[title="Editar"]').trigger('click')
    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false, message: 'busy' })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error actualizando pool: busy')

    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error actualizando pool: {"success":false}')

    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false, message: 'in use' })
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error eliminando pool: in use')
  })

  it('respects pool permissions and auth watcher', async () => {
    isClusterAdmin.value = false
    hasPermissionMock = vi.fn(() => false)
    auth.value = false
    const wrapper = await mountSuspended(PoolsPage)
    await flushPromises()

    expect(mocks.proxmoxRequest).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Crear Pool'))).toBe(false)

    auth.value = true
    await flushPromises()
    expect(wrapper.text()).toContain('web')
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Editar')).toBe(false)
  })
})

describe('roles page', () => {
  beforeEach(() => {
    mocks.proxmoxRequest.mockImplementation(async (endpoint: string, method = 'GET') => {
      if (endpoint.startsWith('/access/roles/') && method === 'PUT') return { success: true }
      return { success: false }
    })
  })

  it('loads roles, filters, refreshes and handles load errors', async () => {
    const wrapper = await mountSuspended(RolesPage)
    await flushPromises()

    expect(mocks.listRoles).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Auditor')
    expect(wrapper.text()).toContain('VM.Audit')
    expect(wrapper.text()).toContain('Sin privilegios')

    const search = wrapper.find('input[placeholder="Buscar roles..."]')
    await search.setValue('oper')
    expect(wrapper.text()).toContain('Operator')
    expect(wrapper.text()).not.toContain('Auditor')
    await search.setValue('nope')
    expect(wrapper.text()).toContain('No se encontraron roles')

    mocks.listRoles.mockRejectedValueOnce(new Error('down'))
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.warn).toHaveBeenCalledWith('Cannot load roles', expect.any(Error))
  })

  it('creates roles selecting privileges and validates id/failures', async () => {
    const wrapper = await mountSuspended(RolesPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Definir Rol'))!.trigger('click')
    expect(wrapper.text()).toContain('Nuevo Rol')

    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    expect(alertMock).toHaveBeenCalledWith('ID de rol requerido')

    await wrapper.find('input[placeholder="Ej. Auditor"]').setValue('CustomRole')
    await wrapper.findAll('button').find((button) => button.text() === 'Todos')!.trigger('click')
    const checked = wrapper.findAll('input[type="checkbox"]').filter((cb) => (cb.element as HTMLInputElement).checked)
    expect(checked.length).toBeGreaterThan(20)

    await wrapper.findAll('button').find((button) => button.text() === 'Ninguno')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Todos')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()

    expect(mocks.createRole).toHaveBeenCalledWith('CustomRole', expect.stringContaining('VM.Audit'))
    expect(wrapper.text()).not.toContain('Nuevo Rol')

    await wrapper.findAll('button').find((button) => button.text().includes('Definir Rol'))!.trigger('click')
    await wrapper.find('input[placeholder="Ej. Auditor"]').setValue('BadRole')
    mocks.createRole.mockResolvedValueOnce({ success: false, message: 'taken' })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: taken')

    mocks.createRole.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: undefined')
  })

  it('edits roles through PUT, deletes with confirm and handles errors', async () => {
    const wrapper = await mountSuspended(RolesPage)
    await flushPromises()

    await wrapper.find('button[title="Editar"]').trigger('click')
    expect(wrapper.text()).toContain('Editar Rol')
    expect(wrapper.find('input[placeholder="Ej. Auditor"]').exists()).toBe(false)
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/access/roles/Auditor', 'PUT', undefined, {
      privs: 'VM.Audit,Sys.Audit'
    })
    expect(wrapper.text()).not.toContain('Editar Rol')

    await wrapper.find('button[title="Editar"]').trigger('click')
    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false, message: 'denied' })
    await wrapper.findAll('button').find((button) => button.text() === 'Guardar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: denied')

    confirmMock.mockReturnValueOnce(false)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    expect(mocks.deleteRole).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(mocks.deleteRole).toHaveBeenCalledWith('Auditor')
    expect(wrapper.text()).not.toContain('Editar Rol')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(true)
    mocks.deleteRole.mockResolvedValueOnce({ success: false, message: 'in use' })
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: in use')

    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click')
    expect(wrapper.text()).not.toContain('Editar Rol')
  })

  it('hides role management controls without permission and loads on auth change', async () => {
    isClusterAdmin.value = false
    hasPermissionMock = vi.fn(() => false)
    auth.value = false
    const wrapper = await mountSuspended(RolesPage)
    await flushPromises()

    expect(mocks.listRoles).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Definir Rol'))).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Editar')).toBe(false)

    auth.value = true
    await flushPromises()
    expect(mocks.listRoles).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Operator')
  })
})
