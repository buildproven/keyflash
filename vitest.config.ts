import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/tests/e2e/**',
      '**/tests/command-execution/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      // The release bar for public projects. `npm run test:coverage` fails below it.
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
      exclude: [
        'node_modules/',
        'tests/',
        '*.config.*',
        '.next/',
        'src/app/layout.tsx',
        'src/app/page.tsx',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // React 19 compatibility: redirect deprecated react-dom/test-utils to our shim
      'react-dom/test-utils': path.resolve(
        __dirname,
        './tests/test-utils-shim.ts'
      ),
    },
  },
})
