// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import UsersPage from '../../app/pages/users.vue'
import PermissionsPage from '../../app/pages/permissions.vue'

const mocks = vi.hoisted(() => ({
  proxmoxRequest: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  updateUser: vi.fn(),
  restoreSession: vi.fn(),
  listGroups: vi.fn(),
  getUserPermissions: vi.fn(),
  listRoles: vi.fn(),
  listACLs: vi.fn(),
  createACL: vi.fn(),
  deleteACL: vi.fn()
}))

const auth = ref(true)
const isClusterAdmin = ref(true)
const username = ref<string | null>('root@pam')
let hasPermissionMock = vi.fn(() => true)
let hasPermissionAnywhereMock = vi.fn(() => true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  isClusterAdmin,
  username,
  restoreSession: mocks.restoreSession,
  proxmoxRequest: mocks.proxmoxRequest,
  createUser: mocks.createUser,
  deleteUser: mocks.deleteUser,
  updateUser: mocks.updateUser,
  listGroups: mocks.listGroups,
  getUserPermissions: mocks.getUserPermissions,
  listRoles: mocks.listRoles,
  listACLs: mocks.listACLs,
  createACL: mocks.createACL,
  deleteACL: mocks.deleteACL,
  hasPermission: hasPermissionMock,
  hasPermissionAnywhere: hasPermissionAnywhereMock
}))

const originalConsoleWarn = console.warn
const originalConsoleError = console.error
let alertMock: ReturnType<typeof vi.fn>
let confirmMock: ReturnType<typeof vi.fn>

const sampleUsers = [
  { userid: 'root@pam', comment: 'Superuser', groups: ['admins'], enable: 1 },
  { userid: 'ana@pve', comment: 'Analyst', groups: [], enable: 0 }
]

beforeEach(() => {
  vi.clearAllMocks()
  auth.value = true
  isClusterAdmin.value = true
  username.value = 'root@pam'
  hasPermissionMock = vi.fn(() => true)
  hasPermissionAnywhereMock = vi.fn(() => true)
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.proxmoxRequest.mockResolvedValue({ success: true, data: sampleUsers })
  mocks.createUser.mockResolvedValue({ success: true })
  mocks.deleteUser.mockResolvedValue({ success: true })
  mocks.updateUser.mockResolvedValue({ success: true })
  mocks.listGroups.mockResolvedValue({
    success: true,
    data: [{ groupid: 'admins' }, { groupid: 'devs' }]
  })
  mocks.listRoles.mockResolvedValue({
    success: true,
    data: [{ roleid: 'PVEAuditor' }, { roleid: 'PVEAdmin' }]
  })
  mocks.listACLs.mockResolvedValue({
    success: true,
    data: [
      { path: '/', roleid: 'PVEAdmin', type: 'user', ugid: 'root@pam' },
      { path: '/vms/100', roleid: 'PVEAuditor', type: 'group', ugid: 'devs' },
      { path: '/pool/web', roleid: 'PVEAuditor', userid: 'ana@pve' }
    ]
  })
  mocks.createACL.mockResolvedValue({ success: true })
  mocks.deleteACL.mockResolvedValue({ success: true })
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

describe('users page', () => {
  it('loads users and groups, filters by search/realm and handles empty results', async () => {
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/access/users', 'GET')
    expect(mocks.listGroups).toHaveBeenCalled()
    expect(wrapper.text()).toContain('root@pam')
    expect(wrapper.text()).toContain('ana@pve')
    expect(wrapper.text()).toContain('Superuser')
    expect(wrapper.text()).toContain('Inactivo')
    expect(wrapper.text()).toContain('admins')

    const search = wrapper.find('input[placeholder="Buscar por ID o nombre..."]')
    await search.setValue('analyst')
    expect(wrapper.text()).toContain('ana@pve')
    expect(wrapper.text()).not.toContain('root@pam')
    await search.setValue('missing')
    expect(wrapper.text()).toContain('No se encontraron usuarios')

    await search.setValue('')
    const realmSelect = wrapper.find('select')
    await realmSelect.setValue('pam')
    expect(wrapper.text()).toContain('root@pam')
    expect(wrapper.text()).not.toContain('ana@pve')
  })

  it('falls back to the current user when listing is forbidden and logs group errors', async () => {
    mocks.proxmoxRequest.mockRejectedValueOnce(new Error('403'))
    mocks.listGroups.mockRejectedValueOnce(new Error('groups down'))
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    expect(console.warn).toHaveBeenCalledWith(
      'Acceso restringido a lista de usuarios. Mostrando usuario actual.',
      expect.any(Error)
    )
    expect(wrapper.text()).toContain('root@pam')
    expect(wrapper.text()).toContain('Usuario Actual (Vista Restringida)')
    expect(console.error).toHaveBeenCalled()

    mocks.proxmoxRequest.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(console.warn).toHaveBeenCalledTimes(2)
  })

  it('creates users with validation, realm suffix and error handling', async () => {
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Nuevo Usuario'))!.trigger('click')
    expect(wrapper.text()).toContain('Nuevo Usuario')

    await wrapper.find('#createUserForm').trigger('submit')
    expect(alertMock).toHaveBeenCalledWith('Usuario y contraseña requeridos')

    const inputs = wrapper.findAll('#createUserForm input')
    await inputs[0]!.setValue('juan')
    await inputs[1]!.setValue('secret')
    await wrapper.find('#createUserForm textarea').setValue('New user')
    const groupCheckboxes = wrapper.findAll('#createUserForm input[type="checkbox"]')
    await groupCheckboxes[0]!.setValue(true)
    await groupCheckboxes[1]!.setValue(true)

    await wrapper.find('#createUserForm').trigger('submit')
    await flushPromises()

    expect(mocks.createUser).toHaveBeenCalledWith('juan@pve', 'secret', 'pve', 'New user', ['admins', 'devs'])
    expect(wrapper.text()).not.toContain('Solo se pueden crear usuarios')

    await wrapper.findAll('button').find((button) => button.text().includes('Nuevo Usuario'))!.trigger('click')
    const inputs2 = wrapper.findAll('#createUserForm input')
    await inputs2[0]!.setValue('ana@pve')
    await inputs2[1]!.setValue('secret')
    mocks.createUser.mockResolvedValueOnce({ success: false, message: 'exists' })
    await wrapper.find('#createUserForm').trigger('submit')
    await flushPromises()
    expect(mocks.createUser).toHaveBeenLastCalledWith('ana@pve', 'secret', 'pve', '', [])
    expect(alertMock).toHaveBeenLastCalledWith('Error: exists')

    mocks.createUser.mockResolvedValueOnce({ success: false })
    await wrapper.find('#createUserForm').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: {"success":false}')
  })

  it('edits users, removes them and handles failures', async () => {
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    await wrapper.find('button[title="Editar"]').trigger('click')
    expect(wrapper.text()).toContain('Editar Usuario')
    await wrapper.find('textarea').setValue('Updated comment')
    const editCheckboxes = wrapper.findAll('input[type="checkbox"]')
    await editCheckboxes[0]!.setValue(true)

    await wrapper.findAll('button').find((button) => button.text().includes('Guardar Cambios'))!.trigger('click')
    await flushPromises()
    expect(mocks.updateUser).toHaveBeenCalledWith('root@pam', {
      comment: 'Updated comment',
      groups: 'admins'
    })
    expect(wrapper.text()).not.toContain('Editar Usuario')

    await wrapper.find('button[title="Editar"]').trigger('click')
    mocks.updateUser.mockResolvedValueOnce({ success: false, message: 'denied' })
    await wrapper.findAll('button').find((button) => button.text().includes('Guardar Cambios'))!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: denied')

    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click')
    expect(wrapper.text()).not.toContain('Editar Usuario')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(false)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    expect(mocks.deleteUser).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(mocks.deleteUser).toHaveBeenCalledWith('root@pam')
    expect(wrapper.text()).not.toContain('Editar Usuario')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(true)
    mocks.deleteUser.mockResolvedValueOnce({ success: false, message: 'in use' })
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: in use')

    await wrapper.find('button[title="Editar"]').trigger('click')
    confirmMock.mockReturnValueOnce(true)
    mocks.deleteUser.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error: {"success":false}')
  })

  it('changes passwords validating confirmation and handling errors', async () => {
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    await wrapper.find('button[title="Cambiar Contraseña"]').trigger('click')
    expect(wrapper.text()).toContain('Cambiar Contraseña')

    const pwdInputs = wrapper.findAll('input[type="password"]')
    await pwdInputs[0]!.setValue('newpass')
    await pwdInputs[1]!.setValue('other')
    await wrapper.findAll('button').find((button) => button.text() === 'Actualizar')!.trigger('click')
    expect(alertMock).toHaveBeenLastCalledWith('Las contraseñas no coinciden')

    await pwdInputs[1]!.setValue('newpass')
    await wrapper.findAll('button').find((button) => button.text() === 'Actualizar')!.trigger('click')
    await flushPromises()
    expect(mocks.updateUser).toHaveBeenCalledWith('root@pam', { password: 'newpass' })
    expect(alertMock).toHaveBeenLastCalledWith('Contraseña actualizada correctamente')
    expect(wrapper.text()).not.toContain('Cambiar Contraseña')

    await wrapper.find('button[title="Cambiar Contraseña"]').trigger('click')
    const pwdInputs2 = wrapper.findAll('input[type="password"]')
    await pwdInputs2[0]!.setValue('x')
    await pwdInputs2[1]!.setValue('x')
    mocks.updateUser.mockResolvedValueOnce({ success: false, message: 'weak' })
    await wrapper.findAll('button').find((button) => button.text() === 'Actualizar')!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error cambiando contraseña: weak')
  })

  it('hides management controls without permission and reloads on auth change', async () => {
    isClusterAdmin.value = false
    hasPermissionMock = vi.fn(() => false)
    auth.value = false
    const wrapper = await mountSuspended(UsersPage)
    await flushPromises()

    expect(mocks.proxmoxRequest).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Nuevo Usuario'))).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.attributes('title') === 'Editar')).toBe(false)

    auth.value = true
    await flushPromises()
    expect(mocks.proxmoxRequest).toHaveBeenCalled()
    expect(wrapper.text()).toContain('ana@pve')
  })
})

describe('permissions page', () => {
  it('loads roles and ACLs, groups them by path and filters', async () => {
    const wrapper = await mountSuspended(PermissionsPage)
    await flushPromises()

    expect(mocks.listRoles).toHaveBeenCalled()
    expect(mocks.listACLs).toHaveBeenCalled()
    expect(wrapper.text()).toContain('/vms/100')
    expect(wrapper.text()).toContain('/pool/web')
    expect(wrapper.text()).toContain('devs')
    expect(wrapper.text()).toContain('3')

    const search = wrapper.find('input[placeholder="Buscar por usuario, grupo o ruta..."]')
    await search.setValue('devs')
    expect(wrapper.text()).toContain('/vms/100')
    expect(wrapper.text()).not.toContain('/pool/web')
    await search.setValue('nothing')
    expect(wrapper.text()).toContain('No se encontraron permisos')
  })

  it('handles load errors and empty ACL lists', async () => {
    mocks.listRoles.mockRejectedValueOnce(new Error('roles down'))
    mocks.listACLs.mockRejectedValueOnce(new Error('acls down'))
    const wrapper = await mountSuspended(PermissionsPage)
    await flushPromises()

    expect(console.warn).toHaveBeenCalledWith('Cannot load roles', expect.any(Error))
    expect(console.warn).toHaveBeenCalledWith('Cannot load ACLs', expect.any(Error))
    expect(wrapper.text()).toContain('No se encontraron permisos')

    mocks.listACLs.mockResolvedValueOnce({ success: false })
    await wrapper.findAll('button').find((button) => button.text().includes('Refrescar'))!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('No se encontraron permisos')
  })

  it('assigns permissions validating fields, normalizing path and subject type', async () => {
    const wrapper = await mountSuspended(PermissionsPage)
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text().includes('Asignar Permiso'))!.trigger('click')
    expect(wrapper.text()).toContain('Asignar Permiso')
    await wrapper.find('form').trigger('submit')
    expect(alertMock).toHaveBeenCalledWith('Todos los campos son obligatorios')

    await wrapper.find('input[placeholder="Ej. /vms/100 o /"]').setValue('vms/200')
    await wrapper.findAll('select')[0]!.setValue('group')
    await wrapper.findAll('select')[1]!.setValue('PVEAuditor')
    await wrapper.find('input[placeholder="my-group"]').setValue('devs')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.createACL).toHaveBeenCalledWith('/vms/200', 'PVEAuditor', {
      propagate: 1,
      groups: 'devs'
    })
    expect(wrapper.text()).not.toContain('Todos los campos son obligatorios')

    await wrapper.findAll('button').find((button) => button.text().includes('Asignar Permiso'))!.trigger('click')
    await wrapper.find('input[placeholder="Ej. /vms/100 o /"]').setValue('/')
    await wrapper.findAll('select')[0]!.setValue('user')
    await wrapper.findAll('select')[1]!.setValue('PVEAdmin')
    await wrapper.find('input[placeholder="user@realm"]').setValue('ana@pve')
    mocks.createACL.mockResolvedValueOnce({ success: false, message: 'nope' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mocks.createACL).toHaveBeenLastCalledWith('/', 'PVEAdmin', { propagate: 1, users: 'ana@pve' })
    expect(alertMock).toHaveBeenLastCalledWith('Error al asignar: nope')

    mocks.createACL.mockResolvedValueOnce({ success: false })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error al asignar: {"success":false}')

    await wrapper.findAll('select')[0]!.setValue('token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mocks.createACL).toHaveBeenLastCalledWith('/', 'PVEAdmin', { propagate: 1, tokens: 'ana@pve' })
  })

  it('revokes permissions for users, groups and tokens', async () => {
    const wrapper = await mountSuspended(PermissionsPage)
    await flushPromises()

    const revokeButtons = () => wrapper.findAll('button[title="Revocar permiso"]')

    confirmMock.mockReturnValueOnce(false)
    await revokeButtons()[0]!.trigger('click')
    expect(mocks.deleteACL).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    await revokeButtons()[0]!.trigger('click')
    await flushPromises()
    expect(mocks.deleteACL).toHaveBeenCalledWith('/', 'PVEAdmin', { users: 'root@pam' })

    confirmMock.mockReturnValueOnce(true)
    await revokeButtons()[1]!.trigger('click')
    await flushPromises()
    expect(mocks.deleteACL).toHaveBeenLastCalledWith('/pool/web', 'PVEAuditor', { users: 'ana@pve' })

    confirmMock.mockReturnValueOnce(true)
    mocks.deleteACL.mockResolvedValueOnce({ success: false, message: 'denied' })
    await revokeButtons()[2]!.trigger('click')
    await flushPromises()
    expect(mocks.deleteACL).toHaveBeenLastCalledWith('/vms/100', 'PVEAuditor', { groups: 'devs' })
    expect(alertMock).toHaveBeenLastCalledWith('Error al eliminar: denied')

    confirmMock.mockReturnValueOnce(true)
    mocks.deleteACL.mockResolvedValueOnce({ success: false })
    await revokeButtons()[2]!.trigger('click')
    await flushPromises()
    expect(alertMock).toHaveBeenLastCalledWith('Error al eliminar: {"success":false}')
  })

  it('hides management actions without permission and loads on auth change', async () => {
    isClusterAdmin.value = false
    hasPermissionMock = vi.fn(() => false)
    auth.value = false
    const wrapper = await mountSuspended(PermissionsPage)
    await flushPromises()

    expect(mocks.listRoles).not.toHaveBeenCalled()
    expect(wrapper.findAll('button').some((button) => button.text().includes('Asignar Permiso'))).toBe(false)
    expect(wrapper.findAll('button').some((button) => button.text() === 'Añadir')).toBe(false)
    expect(wrapper.findAll('button[title="Revocar permiso"]')).toHaveLength(0)

    auth.value = true
    await flushPromises()
    expect(mocks.listRoles).toHaveBeenCalled()
    expect(wrapper.text()).toContain('/vms/100')
  })
})
