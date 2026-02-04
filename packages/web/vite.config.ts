import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    nodePolyfills({
      // Only include modules that can actually be polyfilled
      // fs, net, tty, child_process cannot be polyfilled - use alias stubs instead
      include: ['buffer', 'path', 'process', 'events', 'stream', 'util', 'os', 'http', 'https', 'url', 'crypto'],
      globals: {
        Buffer: true,
        process: true,
      },
    }),
    {
      name: 'wasm-content-type',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          // Ensure .wasm files from node_modules are served with correct MIME type
          if (req.url?.endsWith('.wasm')) {
            _res.setHeader('Content-Type', 'application/wasm');
          }
          next();
        });
      },
    },
  ],
  resolve: {
    // Ensure browser exports are preferred
    conditions: ['browser', 'import', 'module', 'default'],
    alias: {
      // Stub out native Node.js modules that can't run in browser
      // These are pulled in by @aztec packages but not used in browser context
      '@crate-crypto/node-eth-kzg': path.resolve(__dirname, 'src/stubs/node-eth-kzg.ts'),
      // Stub out Node.js-only testing utilities
      '@aztec/ethereum/test': path.resolve(__dirname, 'src/stubs/aztec-ethereum-test.ts'),
    },
  },
  optimizeDeps: {
    esbuildOptions: {
      // Ensure browser conditions are used during pre-bundling
      conditions: ['browser', 'import', 'module', 'default'],
    },
    // Exclude WASM-loading packages from pre-bundling so import.meta.url resolves correctly
    exclude: ['@aztec/noir-acvm_js', '@aztec/noir-noirc_abi'],
  },
  build: {
    rollupOptions: {
      // Externalize native modules that can't be bundled
      external: [
        /\.node$/,
      ],
    },
  },
})
