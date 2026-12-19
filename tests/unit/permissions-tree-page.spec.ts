// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { useRouter } from '#imports'
import PermissionsTreePage from '../../app/pages/permissions-tree.vue'

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  listACLs: vi.fn(),
  listRoles: vi.fn(),
  listGroups: vi.fn(),
  proxmoxRequest: vi.fn(),
  getUserPermissions: vi.fn()
}))

const auth = ref(true)

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: auth,
  isClusterAdmin: ref(false),
  restoreSession: mocks.restoreSession,
  listACLs: mocks.listACLs,
  listRoles: mocks.listRoles,
  listGroups: mocks.listGroups,
  proxmoxRequest: mocks.proxmoxRequest,
  getUserPermissions: mocks.getUserPermissions,
  hasPermission: () => true,
  hasPermissionAnywhere: () => true
}))

const originalConsoleError = console.error

type TreeNode = {
  id: string
  label: string
  meta?: string
  children: TreeNode[]
}

const treeStub = {
  name: 'PermissionTree',
  props: {
    nodes: { type: Array, default: () => [] },
    isRoot: { type: Boolean, default: false }
  },
  template: '<div class="permission-tree-stub" />'
}

const acls = [
  { path: '/', roleid: 'PVEAdmin', userid: 'alice@pve' },
  { path: '/vms/100', role: 'PVEAuditor', group: 'students', type: 'group' },
  { path: '/pool/pool1', roleid: 'PVEDatastoreUser', pool: 'pool1' },
  { path: '/vms/101', roleid: 'PVEVMUser', vmid: '101' },
  { roleid: 'NoAccess', ugid: 'token' },
  { path: '/vms/102', roleid: 'PVEVMUser', vmid: '102' }
]

beforeEach(() => {
  vi.clearAllMocks()
  auth.value = true
  mocks.restoreSession.mockResolvedValue(undefined)
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.listACLs.mockResolvedValue({ success: true, data: acls })
  mocks.listRoles.mockResolvedValue({ success: true, data: [{ roleid: 'PVEAdmin' }] })
  mocks.listGroups.mockResolvedValue({ success: true, data: [{ groupid: 'students' }] })
  mocks.proxmoxRequest.mockImplementation(async (endpoint: string) => {
    if (endpoint === '/access/users') return { success: true, data: [{ userid: 'alice@pve' }] }
    if (endpoint === '/pools') return { success: true, data: [{ poolid: 'pool1' }] }
    if (endpoint === '/cluster/resources?type=vm') return { success: true, data: [{ vmid: '100' }] }
    return { success: false }
  })
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
  vi.restoreAllMocks()
})

describe('permissions-tree page', () => {
  it('prompts unauthenticated users to log in and navigates to root', async () => {
    auth.value = false
    const push = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
    const wrapper = await mountSuspended(PermissionsTreePage, {
      global: { stubs: { PermissionTree: treeStub } }
    })
    await flushPromises()

    expect(mocks.restoreSession).toHaveBeenCalled()
    expect(mocks.listACLs).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('No estás autenticado')

    const loginButton = wrapper.findAll('button').find((button) => button.text().includes('Ir al Login'))
    await loginButton!.trigger('click')
    expect(push).toHaveBeenCalledWith('/')
  })

  it('loads all resources and builds resource/subject trees', async () => {
    const wrapper = await mountSuspended(PermissionsTreePage, {
      global: { stubs: { PermissionTree: treeStub } }
    })
    await flushPromises()

    expect(mocks.listACLs).toHaveBeenCalled()
    expect(mocks.listRoles).toHaveBeenCalled()
    expect(mocks.listGroups).toHaveBeenCalled()
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/access/users', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/pools', 'GET')
    expect(mocks.proxmoxRequest).toHaveBeenCalledWith('/cluster/resources?type=vm', 'GET')

    const trees = wrapper.findAllComponents(treeStub)
    expect(trees).toHaveLength(2)
    expect(trees[0].props('isRoot')).toBe(true)

    const resourcesTree = trees[0].props('nodes') as TreeNode[]
    expect(resourcesTree.map((node) => node.label)).toEqual(['/', '/vms/100', '/pool/pool1', '/vms/101', '/vms/102'])
    const rootNode = resourcesTree.find((node) => node.label === '/')!
    expect(rootNode.children.map((node) => node.label)).toEqual(['PVEAdmin', 'NoAccess'])
    expect(rootNode.children[0].children[0]).toMatchObject({
      label: 'alice@pve (user)',
      meta: 'user'
    })
    expect(rootNode.children[1].children[0]).toMatchObject({ label: 'token (other)', meta: 'other' })

    const vmNode = resourcesTree.find((node) => node.label === '/vms/101')!
    expect(vmNode.children[0]).toMatchObject({ label: 'PVEVMUser' })
    expect(vmNode.children[0].children[0]).toMatchObject({ label: '101 (vm)', meta: 'vm' })
    const poolNode = resourcesTree.find((node) => node.label === '/pool/pool1')!
    expect(poolNode.children[0].children[0]).toMatchObject({ label: 'pool1 (pool)', meta: 'pool' })
    const groupNode = resourcesTree.find((node) => node.label === '/vms/100')!
    expect(groupNode.children[0]).toMatchObject({ label: 'PVEAuditor' })
    expect(groupNode.children[0].children[0]).toMatchObject({ label: 'students (group)', meta: 'group' })

    const subjectsTree = trees[1].props('nodes') as TreeNode[]
    const aliceNode = subjectsTree.find((node) => node.label === 'alice@pve (user)')!
    expect(aliceNode.children.map((node) => node.label)).toEqual(['PVEAdmin'])
    expect(aliceNode.children[0].children[0].label).toBe('/')
    const tokenNode = subjectsTree.find((node) => node.label === 'token (other)')!
    expect(tokenNode.children[0].children[0].label).toBe('/')
    const vmSubject = subjectsTree.find((node) => node.label === '101 (vm)')!
    expect(vmSubject.children[0].label).toBe('PVEVMUser')
    expect(subjectsTree[0].meta).toBeUndefined()
  })

  it('shows explicit errors when listACLs fails and still builds empty trees', async () => {
    mocks.listACLs.mockResolvedValueOnce({ success: false, message: 'access denied' })
    const wrapper = await mountSuspended(PermissionsTreePage, {
      global: { stubs: { PermissionTree: treeStub } }
    })
    await flushPromises()

    expect(wrapper.text()).toContain('Error cargando permisos')
    expect(wrapper.text()).toContain('Error obteniendo ACLs: access denied')
    expect(wrapper.text()).toContain('No se encontraron permisos de recursos o acceso denegado.')
    expect(wrapper.text()).toContain('No se encontraron sujetos con permisos.')
    expect(wrapper.findAllComponents(treeStub)).toHaveLength(0)
  })

  it('shows exception messages and toggles raw ACLs', async () => {
    mocks.listACLs.mockRejectedValueOnce(new Error('network down'))
    const wrapper = await mountSuspended(PermissionsTreePage, {
      global: { stubs: { PermissionTree: treeStub } }
    })
    await flushPromises()

    expect(console.error).toHaveBeenCalledWith('[PermissionsTree] Exception:', expect.any(Error))
    expect(wrapper.text()).toContain('network down')

    await mocks.listACLs.mockResolvedValue({ success: true, data: acls })
    const refresh = wrapper.findAll('button').find((button) => button.text() === 'Refrescar')
    await refresh!.trigger('click')
    await flushPromises()
    expect(wrapper.findAllComponents(treeStub)).toHaveLength(2)

    const rawButton = wrapper.findAll('button').find((button) => button.text() === 'Ver raw ACLs')
    await rawButton!.trigger('click')
    expect(wrapper.find('pre').text()).toContain('"roleid": "PVEAdmin"')
    await rawButton!.trigger('click')
    expect(wrapper.find('pre').exists()).toBe(false)
  })

  it('reports failures for the auxiliary requests as empty data', async () => {
    mocks.proxmoxRequest.mockResolvedValue({ success: false })
    const wrapper = await mountSuspended(PermissionsTreePage, {
      global: { stubs: { PermissionTree: treeStub } }
    })
    await flushPromises()
    expect(wrapper.findAllComponents(treeStub)).toHaveLength(2)
  })
})
