// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useProxmox } from '../../app/composables/useProxmox'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
mockNuxtImport('$fetch', () => fetchMock)

const originalConsoleError = console.error

const LOGIN_TICKET = 'PVE:root@pam:1234567890::abcdef'
const API_TOKEN = 'PVEAPIToken=user@pve!token=secret-value'
const HOST = 'https://pve.test:8006'

const loginResponse = {
  data: {
    ticket: LOGIN_TICKET,
    CSRFPreventionToken: 'csrf-token-123',
    username: 'root@pam'
  }
}

const permissionsData = {
  '/': { 'Sys.Audit': 1 },
  '/vms/100': { 'VM.Audit': 1 },
  '/pool/pool1': { 'VM.Allocate': 1 }
}

const authenticate = (px: ReturnType<typeof useProxmox>, token = LOGIN_TICKET, csrf = 'csrf-token-123') => {
  px.authToken.value = token
  px.csrfToken.value = token.startsWith('PVE:') ? csrf : null
  px.username.value = 'root@pam'
  localStorage.setItem('proxmox-auth-token', token)
  localStorage.setItem('proxmox-csrf-token', csrf)
  localStorage.setItem('proxmox-host', HOST)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.stubGlobal('$fetch', fetchMock)
  console.error = vi.fn()
  const px = useProxmox()
  px.authToken.value = null
  px.csrfToken.value = null
  px.username.value = null
  px.userPermissions.value = {}
})

afterEach(() => {
  console.error = originalConsoleError
  vi.unstubAllGlobals()
})

describe('useProxmox login and session', () => {
  it('logs in, stores credentials in state and localStorage, and loads permissions', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/proxmox/login') return loginResponse
      if (url === '/api/proxmox/request') return { data: permissionsData }
      throw new Error(`Unexpected URL: ${url}`)
    })
    const px = useProxmox()

    const result = await px.login('root@pam', 'secret', HOST)

    expect(result).toEqual({
      success: true,
      message: 'Login exitoso',
      data: loginResponse.data
    })
    expect(px.authToken.value).toBe(LOGIN_TICKET)
    expect(px.csrfToken.value).toBe('csrf-token-123')
    expect(px.username.value).toBe('root@pam')
    expect(px.isAuthenticated.value).toBe(true)
    expect(localStorage.getItem('proxmox-auth-token')).toBe(LOGIN_TICKET)
    expect(localStorage.getItem('proxmox-csrf-token')).toBe('csrf-token-123')
    expect(localStorage.getItem('proxmox-username')).toBe('root@pam')
    expect(localStorage.getItem('proxmox-host')).toBe(HOST)
    expect(px.userPermissions.value).toEqual(permissionsData)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/proxmox/login', {
      method: 'POST',
      body: { username: 'root@pam', password: 'secret', host: HOST }
    })
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/proxmox/request', {
      method: 'POST',
      body: expect.objectContaining({
        endpoint: '/access/permissions',
        method: 'GET',
        host: HOST,
        authToken: LOGIN_TICKET,
        csrfToken: 'csrf-token-123'
      })
    })
  })

  it('returns a failed result without changing auth state when login throws', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network down'))
    const px = useProxmox()

    const result = await px.login('root@pam', 'wrong', HOST)

    expect(result.success).toBe(false)
    expect(result.message).toBe('Network down')
    expect(px.authToken.value).toBeNull()
    expect(px.isAuthenticated.value).toBe(false)
    expect(console.error).toHaveBeenCalled()
  })

  it('reports an invalid response when login returns no data', async () => {
    fetchMock.mockResolvedValueOnce({})
    const px = useProxmox()

    const result = await px.login('root@pam', 'secret', HOST)

    expect(result).toEqual({ success: false, message: 'Error en la respuesta del servidor' })
    expect(px.isAuthenticated.value).toBe(false)
  })

  it('logs out and clears state and localStorage', async () => {
    const px = useProxmox()
    authenticate(px)

    px.logout()

    expect(px.authToken.value).toBeNull()
    expect(px.csrfToken.value).toBeNull()
    expect(px.username.value).toBeNull()
    expect(px.isAuthenticated.value).toBe(false)
    expect(localStorage.getItem('proxmox-auth-token')).toBeNull()
    expect(localStorage.getItem('proxmox-csrf-token')).toBeNull()
    expect(localStorage.getItem('proxmox-username')).toBeNull()
    expect(localStorage.getItem('proxmox-host')).toBeNull()
  })

  it('restores a stored session and refreshes permissions', async () => {
    localStorage.setItem('proxmox-auth-token', LOGIN_TICKET)
    localStorage.setItem('proxmox-csrf-token', 'csrf-stored')
    localStorage.setItem('proxmox-username', 'root@pam')
    localStorage.setItem('proxmox-host', HOST)
    fetchMock.mockResolvedValue({ data: permissionsData })
    const px = useProxmox()

    px.restoreSession()

    expect(px.authToken.value).toBe(LOGIN_TICKET)
    expect(px.csrfToken.value).toBe('csrf-stored')
    expect(px.username.value).toBe('root@pam')
    expect(px.isAuthenticated.value).toBe(true)
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    expect(fetchMock.mock.calls[0]?.[1]?.body).toMatchObject({
      endpoint: '/access/permissions',
      method: 'GET',
      host: HOST
    })
  })

  it('does nothing on restore when there is no stored token', () => {
    const px = useProxmox()

    px.restoreSession()

    expect(px.isAuthenticated.value).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('useProxmox request client', () => {
  it('sends a GET request through the proxy using the stored host and ticket headers', async () => {
    const px = useProxmox()
    authenticate(px)
    fetchMock.mockResolvedValueOnce({ data: { version: '9.1.1' } })

    const result = await px.proxmoxRequest('/version', 'GET')

    expect(result).toEqual({ success: true, data: { version: '9.1.1' } })
    expect(fetchMock).toHaveBeenCalledWith('/api/proxmox/request', {
      method: 'POST',
      body: {
        endpoint: '/version',
        method: 'GET',
        host: HOST,
        data: undefined,
        authToken: LOGIN_TICKET,
        csrfToken: 'csrf-token-123'
      }
    })
  })

  it('sends POST data and an API token without a CSRF token', async () => {
    const px = useProxmox()
    authenticate(px, API_TOKEN, '')
    fetchMock.mockResolvedValueOnce({ data: null })

    const result = await px.proxmoxRequest('/nodes/pve/status', 'POST', HOST, { command: 'start' })

    expect(result.success).toBe(true)
    expect(fetchMock.mock.calls[0]?.[1]?.body).toEqual({
      endpoint: '/nodes/pve/status',
      method: 'POST',
      host: HOST,
      data: { command: 'start' },
      authToken: API_TOKEN,
      csrfToken: null
    })
  })

  it('throws before making a request when there is no auth token', async () => {
    const px = useProxmox()

    await expect(px.proxmoxRequest('/version', 'GET', HOST)).rejects.toThrow('No autenticado')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('extracts Proxmox error messages and details from a failed request', async () => {
    const px = useProxmox()
    authenticate(px)
    const axiosError = {
      data: {
        message: 'Permission check failed (/vms/100, VM.Audit)',
        errors: { vmid: 'missing permission' }
      }
    }
    fetchMock.mockRejectedValueOnce(axiosError)

    const result = await px.proxmoxRequest('/nodes/pve/qemu/100/status/start', 'POST', HOST)

    expect(result).toMatchObject({
      success: false,
      message: 'Permission check failed (/vms/100, VM.Audit)',
      details: { vmid: 'missing permission' }
    })
    expect(result.error).toBe(axiosError)
  })

  it('uses Error.message for a generic network failure', async () => {
    const px = useProxmox()
    authenticate(px)
    fetchMock.mockRejectedValueOnce(new Error('socket hang up'))

    const result = await px.proxmoxRequest('/version', 'GET', HOST)

    expect(result).toMatchObject({ success: false, message: 'socket hang up' })
    expect(result.details).toBeUndefined()
  })
})

describe('useProxmox RBAC', () => {
  it('checks root, path and pool permissions', () => {
    const px = useProxmox()
    px.userPermissions.value = {
      '/': { 'Sys.Audit': 1 },
      '/vms/100': { 'VM.Audit': 1 },
      '/pool/pool1': { 'VM.Allocate': 1 }
    }

    expect(px.hasPermission('Sys.Audit')).toBe(true)
    expect(px.hasPermission('VM.Audit', '/vms/100')).toBe(true)
    expect(px.hasPermission('VM.Audit', '/vms/101')).toBe(false)
    expect(px.hasPermission('VM.Allocate', '/vms/200', 'pool1')).toBe(true)
    expect(px.hasPermission('VM.Allocate', '/vms/200', 'pool2')).toBe(false)
    expect(px.hasPermission('VM.Console', '/vms/100')).toBe(false)
  })

  it('finds permissions on any path', () => {
    const px = useProxmox()
    px.userPermissions.value = {
      '/vms/100': { 'VM.Audit': 1 },
      '/pool/pool1': { 'VM.Allocate': 1 }
    }

    expect(px.hasPermissionAnywhere('VM.Audit')).toBe(true)
    expect(px.hasPermissionAnywhere('VM.Allocate')).toBe(true)
    expect(px.hasPermissionAnywhere('Sys.Audit')).toBe(false)
  })

  it('marks cluster admins by permission or root username', () => {
    const px = useProxmox()
    px.userPermissions.value = { '/': { 'Sys.Audit': 1 } }
    expect(px.isClusterAdmin.value).toBe(true)

    px.userPermissions.value = {}
    expect(px.isClusterAdmin.value).toBe(false)

    px.username.value = 'root@pam'
    expect(px.isClusterAdmin.value).toBe(true)

    px.username.value = 'user@pve'
    expect(px.isClusterAdmin.value).toBe(false)
  })

  it('loads and stores current user permissions', async () => {
    const px = useProxmox()
    authenticate(px)
    fetchMock.mockResolvedValueOnce({ data: permissionsData })

    const result = await px.getUserPermissions()

    expect(result).toEqual({ success: true, data: permissionsData })
    expect(px.userPermissions.value).toEqual(permissionsData)
  })

  it('handles permission loading failures', async () => {
    const px = useProxmox()
    authenticate(px)
    fetchMock.mockRejectedValueOnce(new Error('forbidden'))

    const failedRequest = await px.getUserPermissions()
    expect(failedRequest).toMatchObject({ success: false, message: 'forbidden' })

    px.authToken.value = null
    const missingAuth = await px.getUserPermissions()
    expect(missingAuth).toEqual({ success: false })
    expect(console.error).toHaveBeenCalled()
  })
})

describe('useProxmox API helper methods', () => {
  beforeEach(() => {
    const px = useProxmox()
    authenticate(px)
    fetchMock.mockResolvedValue({ data: { ok: true } })
  })

  const lastRequestBody = () => fetchMock.mock.calls.at(-1)?.[1]?.body as Record<string, unknown>

  it('exposes user CRUD helpers with encoded endpoints', async () => {
    const px = useProxmox()

    await px.deleteUser('bob@pve')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/users/bob%40pve', method: 'DELETE' })

    await px.updateUser('bob@pve', { comment: 'Updated' })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/users/bob%40pve',
      method: 'PUT',
      data: { comment: 'Updated' }
    })

    await px.changeUserPassword('bob@pve', 'new-secret')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/password',
      method: 'PUT',
      data: { userid: 'bob@pve', password: 'new-secret' }
    })
  })

  it('sanitizes user creation payloads and realms', async () => {
    const px = useProxmox()

    await px.createUser('alice', 'pass', 'pve', 'Alice', ['admins', 'devs'])
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/users',
      method: 'POST',
      data: {
        userid: 'alice@pve',
        password: 'pass',
        comment: 'Alice',
        groups: 'admins,devs'
      }
    })

    await px.createUser(' bob@pam ', 'pass', 'pve', undefined, '  admins  ')
    expect(lastRequestBody()?.data).toMatchObject({ userid: 'bob@pam', groups: 'admins' })

    await px.createUser('carol@ldap', 'pass', 'pve')
    expect(lastRequestBody()?.data).toMatchObject({ userid: 'carol@ldap' })
  })

  it('exposes group, pool, node and role helpers', async () => {
    const px = useProxmox()

    await px.listGroups()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/groups', method: 'GET' })

    await px.createGroup('admins', 'Admin group')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/groups',
      method: 'POST',
      data: { groupid: 'admins', comment: 'Admin group' }
    })

    await px.updateGroup('admins', { comment: 'Updated' })
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/groups/admins', method: 'PUT' })

    await px.deleteGroup('admins')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/groups/admins', method: 'DELETE' })

    await px.listPools()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/pools', method: 'GET' })

    await px.listNodes()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes', method: 'GET' })

    await px.listVMResources()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/cluster/resources', method: 'GET' })

    await px.listRoles()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/roles', method: 'GET' })

    await px.createRole('Auditor', 'Sys.Audit')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/roles',
      method: 'POST',
      data: { roleid: 'Auditor', privs: 'Sys.Audit' }
    })

    await px.deleteRole('Auditor')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/access/roles/Auditor', method: 'DELETE' })

    await px.addVmToPool('pool 1', 100)
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/pools/pool%201',
      method: 'PUT',
      data: { vms: '100' }
    })
  })

  it('builds network and storage helper requests', async () => {
    const px = useProxmox()

    await px.getNodeNetworks('pve node')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve%20node/network', method: 'GET' })

    await px.listStorages('pve')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/storage', method: 'GET' })

    await px.listStorageContent('pve', 'local')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/storage/local/content', method: 'GET' })

    await px.listStorageContent('pve', 'local', 'iso')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/storage/local/content?content=iso', method: 'GET' })

    await px.downloadUrlToStorage('pve', 'local', 'https://example.com/a.iso', 'a.iso', 'iso')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/storage/local/download-url',
      method: 'POST',
      data: { content: 'iso', filename: 'a.iso', url: 'https://example.com/a.iso' }
    })
  })

  it('builds machine lifecycle and VNC helpers', async () => {
    const px = useProxmox()

    await px.createQemu('pve', { vmid: 100, name: 'test' })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/qemu',
      method: 'POST',
      data: { vmid: 100, name: 'test' }
    })

    await px.createLxc('pve', { vmid: 101, hostname: 'ct' })
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/lxc', method: 'POST' })

    await px.updateMachineConfig('pve', 'qemu', 100, { name: 'renamed' })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/qemu/100/config',
      method: 'PUT',
      data: { name: 'renamed' }
    })

    await px.setMachineStatus('pve', 'lxc', 101, 'reboot')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/lxc/101/status/reboot', method: 'POST' })

    await px.deleteMachine('pve', 'qemu', 100)
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/qemu/100', method: 'DELETE' })

    await px.getVncTicket('pve', 'qemu', 106)
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/qemu/106/vncproxy',
      method: 'POST',
      data: { websocket: 1 }
    })

    await px.cloneMachine('pve', 'lxc', 101, { newid: 102 })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/lxc/101/clone',
      method: 'POST',
      data: { newid: 102 }
    })
  })

  it('normalizes ACL creation and deletion payloads', async () => {
    const px = useProxmox()

    await px.createACL('/pool/pool1', 'PVEAdmin', { user: 'alice@pve' })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/acl',
      method: 'PUT',
      data: { path: '/pool/pool1', roles: 'PVEAdmin', propagate: 1, users: 'alice@pve' }
    })

    await px.createACL('vms/100', 'PVEAuditor', {
      group: 'admins',
      propagate: false,
      tokens: 'alice@pve!token'
    })
    expect(lastRequestBody()?.data).toMatchObject({
      path: '/vms/100',
      roles: 'PVEAuditor',
      propagate: 0,
      groups: 'admins',
      tokens: 'alice@pve!token'
    })

    await px.createACL('/vms/101', 'PVEAdmin', { users: 'bob@pve' })
    expect(lastRequestBody()?.data).toMatchObject({ path: '/vms/101', users: 'bob@pve', propagate: 1 })

    await expect(px.createACL('/vms/102', 'PVEAdmin')).rejects.toThrow(
      'Debes especificar al menos un usuario o grupo para la ACL'
    )

    await px.deleteACL('/pool/pool2', 'PVEAdmin', { user: 'alice@pve' })
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/access/acl',
      method: 'PUT',
      data: { path: '/pool/pool2', delete: 1, roles: 'PVEAdmin', users: 'alice@pve' }
    })

    await px.deleteACL('/vms/100')
    expect(lastRequestBody()?.data).toEqual({ path: '/vms/100', delete: 1 })
  })

  it('builds cluster and node task queries with optional filters', async () => {
    const px = useProxmox()

    await px.getClusterLog()
    expect(lastRequestBody()).toMatchObject({ endpoint: '/cluster/tasks?limit=50', method: 'GET' })

    await px.getClusterLog(10, 'alice@pve')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/cluster/tasks?limit=10&userfilter=alice%40pve',
      method: 'GET'
    })

    await px.getNodeTasks('pve')
    expect(lastRequestBody()).toMatchObject({ endpoint: '/nodes/pve/tasks?limit=50', method: 'GET' })

    await px.getNodeTasks('pve', 25, 'bob@pve')
    expect(lastRequestBody()).toMatchObject({
      endpoint: '/nodes/pve/tasks?limit=25&userfilter=bob%40pve',
      method: 'GET'
    })
  })
})
