// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import aclMiddleware from '../../app/middleware/acl.global'

const mocks = vi.hoisted(() => ({
  isAuthenticated: { value: true },
  isClusterAdmin: { value: false },
  getUserPermissions: vi.fn(),
  hasPermissionAnywhere: vi.fn(),
  hasPermission: vi.fn(),
  navigateTo: vi.fn((path: string) => ({ redirected: path }))
}))

mockNuxtImport('useProxmox', () => () => ({
  isAuthenticated: mocks.isAuthenticated,
  isClusterAdmin: mocks.isClusterAdmin,
  getUserPermissions: mocks.getUserPermissions,
  hasPermissionAnywhere: mocks.hasPermissionAnywhere,
  hasPermission: mocks.hasPermission
}))

mockNuxtImport('navigateTo', () => mocks.navigateTo)

const run = (path: string) => aclMiddleware({ path } as never, {} as never)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.isAuthenticated.value = true
  mocks.isClusterAdmin.value = false
  mocks.getUserPermissions.mockResolvedValue(undefined)
  mocks.hasPermissionAnywhere.mockReturnValue(false)
  mocks.hasPermission.mockReturnValue(false)
})

describe('acl.global middleware', () => {
  it('allows public login routes without fetching permissions', async () => {
    expect(await run('/')).toBeUndefined()
    expect(await run('/index')).toBeUndefined()
    expect(mocks.getUserPermissions).not.toHaveBeenCalled()
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })

  it('redirects unauthenticated users to the login page', async () => {
    mocks.isAuthenticated.value = false
    expect(await run('/users')).toEqual({ redirected: '/' })
    expect(mocks.navigateTo).toHaveBeenCalledWith('/')
    expect(mocks.getUserPermissions).not.toHaveBeenCalled()
  })

  it('refreshes permissions and allows the dashboard for any authenticated user', async () => {
    expect(await run('/dashboard')).toBeUndefined()
    expect(mocks.getUserPermissions).toHaveBeenCalledTimes(1)
  })

  it('allows cluster administrators on every route', async () => {
    mocks.isClusterAdmin.value = true
    expect(await run('/users')).toBeUndefined()
    expect(mocks.hasPermissionAnywhere).not.toHaveBeenCalled()
  })

  it('allows unknown routes without permission checks', async () => {
    expect(await run('/not-a-protected-route')).toBeUndefined()
    expect(mocks.hasPermissionAnywhere).not.toHaveBeenCalled()
  })

  it('checks VM.Audit for /machines', async () => {
    expect(await run('/machines')).toEqual({ redirected: '/dashboard' })
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'VM.Audit')
    expect(await run('/machines')).toBeUndefined()
  })

  it('allows /networks with Sys.Audit or SDN.Audit', async () => {
    expect(await run('/networks')).toEqual({ redirected: '/dashboard' })
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'Sys.Audit')
    expect(await run('/networks')).toBeUndefined()
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'SDN.Audit')
    expect(await run('/networks')).toBeUndefined()
  })

  it('allows /users with User.Audit or User.Modify', async () => {
    expect(await run('/users')).toEqual({ redirected: '/dashboard' })
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'User.Audit')
    expect(await run('/users')).toBeUndefined()
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'User.Modify')
    expect(await run('/users')).toBeUndefined()
  })

  it('allows /pools with Pool.Audit or VM.Allocate', async () => {
    expect(await run('/pools')).toEqual({ redirected: '/dashboard' })
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'VM.Allocate')
    expect(await run('/pools')).toBeUndefined()
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'Pool.Audit')
    expect(await run('/pools')).toBeUndefined()
  })

  it('allows /permissions and /roles with Sys.Audit or Permissions.Modify', async () => {
    for (const path of ['/permissions', '/roles']) {
      mocks.hasPermissionAnywhere.mockReturnValue(false)
      expect(await run(path)).toEqual({ redirected: '/dashboard' })
      mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'Sys.Audit')
      expect(await run(path)).toBeUndefined()
      mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'Permissions.Modify')
      expect(await run(path)).toBeUndefined()
    }
  })

  it('allows /groups with User.Audit or Group.Allocate', async () => {
    expect(await run('/groups')).toEqual({ redirected: '/dashboard' })
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'Group.Allocate')
    expect(await run('/groups')).toBeUndefined()
    mocks.hasPermissionAnywhere.mockImplementation((perm: string) => perm === 'User.Audit')
    expect(await run('/groups')).toBeUndefined()
  })

  it('requires root Sys.Audit for /permissions-tree', async () => {
    expect(await run('/permissions-tree')).toEqual({ redirected: '/dashboard' })
    expect(mocks.hasPermission).toHaveBeenCalledWith('Sys.Audit', '/')
    mocks.hasPermission.mockReturnValue(true)
    expect(await run('/permissions-tree')).toBeUndefined()
  })
})
