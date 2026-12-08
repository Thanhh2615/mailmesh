import { defineConfig } from 'tsup'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'tempmail/index': 'src/tempmail/index.ts',
    'browser/index': 'src/browser/index.ts',
    'http/index': 'src/http/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: false,
  splitting: false,
  treeshake: true,
  target: 'node20',
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.js' : '.cjs',
    }
  },
  external: [
    'axios',
    'http-proxy-agent',
    'https-proxy-agent',
    'socks-proxy-agent',
    'playwright-core',
  ],
})
