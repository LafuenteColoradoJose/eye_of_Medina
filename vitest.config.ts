import { defineVitestConfig } from '@nuxt/test-utils/config'

export default defineVitestConfig({
  test: {
    environment: 'happy-dom', // Faster than jsdom
    include: ['tests/unit/**/*.spec.ts'], // Ignorar los de Playwright (E2E)
    coverage: {
      provider: 'v8',
      reporter: [['text', { skipFull: false }], 'json', 'html'],
      include: ['app/**/*.{ts,vue}', 'server/**/*.ts'],
      exclude: ['node_modules', 'dist', '.nuxt', 'tests', '**/*.d.ts'],
      // Umbrales por módulo crítico: las páginas grandes de la app quedan fuera
      // de los umbrales a propósito, aunque sí aparecen en el informe.
      thresholds: {
        // Umbral global mínimo para evitar regresiones en la suite.
        statements: 90,
        branches: 85,
        functions: 85,
        lines: 92,
        'app/components/**': {
          statements: 90,
          branches: 85,
          functions: 85,
          lines: 92
        },
        'app/composables/**': {
          statements: 90,
          branches: 75,
          functions: 90,
          lines: 92
        },
        'app/middleware/**': {
          statements: 90,
          branches: 85,
          functions: 90,
          lines: 90
        },
        'app/utils/**': {
          statements: 75,
          branches: 90,
          functions: 90,
          lines: 75
        },
        'app/layouts/**': {
          statements: 90,
          branches: 80,
          functions: 90,
          lines: 90
        },
        'app/plugins/**': {
          statements: 90,
          branches: 90,
          functions: 90,
          lines: 90
        },
        'app/pages/{index,networks,permissions-tree}.vue': {
          statements: 90,
          branches: 75,
          functions: 85,
          lines: 90
        },
        'app/pages/{groups,pools,roles}.vue': {
          statements: 90,
          branches: 85,
          functions: 85,
          lines: 90
        },
        'app/pages/{dashboard,machines,permissions,resources,storage,users}.vue': {
          statements: 90,
          branches: 72,
          functions: 80,
          lines: 90
        },
        'app/app.vue': {
          statements: 100,
          branches: 50,
          functions: 100,
          lines: 100
        },
        'app/pages/console/**': {
          statements: 85,
          branches: 70,
          functions: 90,
          lines: 90
        },
        'server/**': {
          statements: 95,
          branches: 80,
          functions: 85,
          lines: 95
        }
      }
    }
  }
})
