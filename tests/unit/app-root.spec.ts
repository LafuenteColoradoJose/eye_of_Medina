// @vitest-environment nuxt
import { describe, it, expect } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import App from '../../app/app.vue'

describe('app root', () => {
  it('renders the layout shell with the page outlet', async () => {
    const wrapper = await mountSuspended(App, {
      global: {
        stubs: {
          NuxtLayout: { template: '<div class="app-shell"><slot /></div>' },
          NuxtPage: { template: '<main class="app-page" />' }
        }
      }
    })

    expect(wrapper.find('.app-shell').exists()).toBe(true)
    expect(wrapper.find('.app-page').exists()).toBe(true)
  })
})
