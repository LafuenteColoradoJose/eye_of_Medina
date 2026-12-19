// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { usePermissions } from '../../app/composables/usePermissions'
import { useUI } from '../../app/composables/useUI'

const { proxmoxRequestMock } = vi.hoisted(() => ({ proxmoxRequestMock: vi.fn() }))
mockNuxtImport('useProxmox', () => () => ({ proxmoxRequest: proxmoxRequestMock }))

const originalConsoleError = console.error

beforeEach(() => {
  vi.clearAllMocks()
  console.error = vi.fn()
})

afterEach(() => {
  console.error = originalConsoleError
})

describe('usePermissions', () => {
  it('returns permissions from a successful request', async () => {
    proxmoxRequestMock.mockResolvedValueOnce({
      success: true,
      data: { 'VM.Audit': 1, 'VM.Console': 0 }
    })
    const { fetchPermissions } = usePermissions()

    const result = await fetchPermissions('/vms/100')

    expect(result).toEqual({ success: true, permissions: { 'VM.Audit': 1, 'VM.Console': 0 } })
    expect(proxmoxRequestMock).toHaveBeenCalledWith(
      '/access/permissions?path=%2Fvms%2F100',
      'GET'
    )
  })

  it('defaults to the root path and empty permissions on missing response data', async () => {
    proxmoxRequestMock.mockResolvedValueOnce({ success: true, data: null })
    const { fetchPermissions } = usePermissions()

    const result = await fetchPermissions()

    expect(result).toEqual({ success: true, permissions: {} })
    expect(proxmoxRequestMock).toHaveBeenCalledWith('/access/permissions?path=%2F', 'GET')
  })

  it('returns a failed result when the request succeeds with success=false', async () => {
    proxmoxRequestMock.mockResolvedValueOnce({ success: false, message: 'denied' })
    const { fetchPermissions } = usePermissions()

    expect(await fetchPermissions('/')).toEqual({ success: false, permissions: {} })
  })

  it('catches request errors and logs them', async () => {
    proxmoxRequestMock.mockRejectedValueOnce(new Error('network'))
    const { fetchPermissions } = usePermissions()

    expect(await fetchPermissions('/vms/100')).toEqual({ success: false, permissions: {} })
    expect(console.error).toHaveBeenCalledWith('Error fetching permissions', expect.any(Error))
  })

  it('checks truthy permission values', () => {
    const { has } = usePermissions()

    expect(has({ 'VM.Audit': 1 }, 'VM.Audit')).toBe(true)
    expect(has({ 'VM.Audit': 0 }, 'VM.Audit')).toBe(false)
    expect(has({}, 'VM.Audit')).toBe(false)
    expect(has(undefined as unknown as Record<string, number>, 'VM.Audit')).toBe(false)
  })
})

describe('useUI tasks drawer state', () => {
  it('toggles, opens and closes the tasks drawer', () => {
    const ui = useUI()
    ui.closeTasksDrawer()
    expect(ui.isTasksDrawerOpen.value).toBe(false)

    ui.toggleTasksDrawer()
    expect(ui.isTasksDrawerOpen.value).toBe(true)

    ui.closeTasksDrawer()
    expect(ui.isTasksDrawerOpen.value).toBe(false)

    ui.openTasksDrawer()
    expect(ui.isTasksDrawerOpen.value).toBe(true)

    ui.toggleTasksDrawer()
    expect(ui.isTasksDrawerOpen.value).toBe(false)
  })
})
