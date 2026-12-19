// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useRouter } from '#imports'
import { flushPromises } from '@vue/test-utils'
import StatsCard from '../../app/components/StatsCard.vue'
import Footer from '../../app/components/footer.vue'
import Logo from '../../app/components/logo.vue'
import PermissionTree from '../../app/components/PermissionTree.vue'
import Login from '../../app/components/login.vue'

const { loginMock } = vi.hoisted(() => ({
  loginMock: vi.fn()
}))

mockNuxtImport('useProxmox', () => () => ({ login: loginMock }))

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('StatsCard', () => {
  it('renders label, value, subtext and default icon slots', async () => {
    const wrapper = await mountSuspended(StatsCard, {
      props: { label: 'CPU', value: '42%', subtext: '4 cores' }
    })

    expect(wrapper.text()).toContain('CPU')
    expect(wrapper.text()).toContain('42%')
    expect(wrapper.text()).toContain('4 cores')
    expect(wrapper.findAll('svg').length).toBeGreaterThanOrEqual(2)
  })

  it('renders custom icons provided through slots', async () => {
    const wrapper = await mountSuspended(StatsCard, {
      props: { label: 'RAM', value: 16 },
      slots: {
        icon: '<span class="custom-icon">icon</span>',
        'icon-bg': '<span class="custom-bg">bg</span>'
      }
    })

    expect(wrapper.find('.custom-icon').exists()).toBe(true)
    expect(wrapper.find('.custom-bg').exists()).toBe(true)
  })
})

describe('footer and logo', () => {
  it('renders footer attribution links', async () => {
    const wrapper = await mountSuspended(Footer)
    expect(wrapper.text()).toContain('IES Medina Azahara')
    expect(wrapper.text()).toContain('José Lafuente Colorado')
    expect(wrapper.text()).toContain('GitHub')
    expect(wrapper.text()).toContain('LinkedIn')
    expect(wrapper.find('a[href="https://www.iesmedinaazahara.es/"]').exists()).toBe(true)
  })

  it('renders the logo image with alt text', async () => {
    const wrapper = await mountSuspended(Logo)
    const img = wrapper.find('img')
    expect(img.attributes('src')).toBe('/Logo_Eye_of_Medina.svg')
    expect(img.attributes('alt')).toBe('Eye of Medina Logo')
  })
})

describe('PermissionTree', () => {
  const createNodes = () => [
    {
      id: 'root',
      label: '/',
      meta: 'root',
      details: 'Root details',
      open: false,
      children: [
        {
          id: 'vms',
          label: 'vms',
          open: false,
          children: [{ id: 'vms-100', label: '100', details: 'VM 100', open: false }]
        }
      ]
    }
  ]

  it('renders nodes, meta, details and toggles individual nodes', async () => {
    const nodes = createNodes()
    const wrapper = await mountSuspended(PermissionTree, {
      props: { nodes, isRoot: true }
    })

    expect(wrapper.text()).toContain('/')
    expect(wrapper.text()).toContain('root')
    expect(wrapper.text()).toContain('Root details')
    expect(nodes[0].open).toBe(false)

    await wrapper.find('details > summary').trigger('click')
    expect(nodes[0].open).toBe(true)

    await wrapper.find('details > summary').trigger('click')
    expect(nodes[0].open).toBe(false)
  })

  it('expands and collapses the whole tree from the root control', async () => {
    const nodes = createNodes()
    const wrapper = await mountSuspended(PermissionTree, {
      props: { nodes, isRoot: true }
    })

    const button = wrapper.find('button')
    expect(button.text()).toContain('Desplegar todo')
    expect(button.attributes('title')).toBe('Desplegar todo')

    await button.trigger('click')
    expect(button.text()).toContain('Replegar todo')
    expect(nodes[0].open).toBe(true)
    expect(nodes[0].children?.[0].open).toBe(true)
    expect(nodes[0].children?.[0].children?.[0].open).toBe(true)

    await button.trigger('click')
    expect(button.text()).toContain('Desplegar todo')
    expect(nodes[0].open).toBe(false)
    expect(nodes[0].children?.[0].children?.[0].open).toBe(false)
  })

  it('renders without root controls by default', async () => {
    const wrapper = await mountSuspended(PermissionTree, {
      props: { nodes: [{ id: 'a', label: 'A' }] }
    })

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('A')
  })
})

describe('login component', () => {
  it('submits credentials, shows loading and redirects after successful login', async () => {
    vi.useFakeTimers()
    const routerPushMock = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
    let resolveLogin: (value: { success: boolean }) => void = () => {}
    loginMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveLogin = resolve
    }))
    const wrapper = await mountSuspended(Login)

    expect(wrapper.find('#username').element).toHaveProperty('value', 'root')
    expect(wrapper.find('#realm').element).toHaveProperty('value', 'pam')

    await wrapper.find('#username').setValue('alice')
    await wrapper.find('#realm').setValue('pve')
    await wrapper.find('#password').setValue('secret')
    await wrapper.find('#proxmox-host').setValue('https://pve.example:8006')
    await wrapper.find('form').trigger('submit')
    await wrapper.vm.$nextTick()

    expect(loginMock).toHaveBeenCalledWith('alice@pve', 'secret', 'https://pve.example:8006')
    expect(wrapper.find('button[type="submit"]').text()).toBe('Conectando...')
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeDefined()

    resolveLogin({ success: true })
    await flushPromises()

    expect(wrapper.text()).toContain('¡Login exitoso! Redirigiendo...')
    expect(wrapper.find('button[type="submit"]').text()).toBe('Login')

    vi.advanceTimersByTime(1000)
    await flushPromises()
    expect(routerPushMock).toHaveBeenCalledWith('/dashboard')
  })

  it('shows the server error message when login fails', async () => {
    const routerPushMock = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
    loginMock.mockResolvedValueOnce({ success: false, message: 'Credenciales inválidas' })
    const wrapper = await mountSuspended(Login)

    await wrapper.find('#password').setValue('bad')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const alert = wrapper.find('.status-error')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toBe('Credenciales inválidas')
    expect(routerPushMock).not.toHaveBeenCalled()
  })

  it('shows a fallback error message when login fails without details', async () => {
    loginMock.mockResolvedValueOnce({ success: false })
    const wrapper = await mountSuspended(Login)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('.status-error').text()).toBe('Error al iniciar sesión')
  })
})
