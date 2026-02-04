import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  splitting: false,
  target: 'es2022',
  platform: 'neutral',
  external: [
    '@aztec/aztec.js',
    '@aztec/pxe',
    '@aztec/foundation',
    '@aztec/stdlib',
    '@aztec/wallet-sdk',
    '@aztec-card/contracts',
  ],
});
