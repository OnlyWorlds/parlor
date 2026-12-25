/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { licensesPlugin } from './scripts/licenses.mjs';

/**
 * licenses.txt: the licence of every package and icon set in the build, read from the build itself
 * (scripts/licenses.mjs); a package without one stops it.
 */
const LICENSES = licensesPlugin({
  head: `Licences of the code and fonts the Parlor uses

The Parlor is made by OnlyWorlds under the MIT License
(https://github.com/OnlyWorlds/parlor). It is built with the work of others:
each package and icon set in it is named here, with its licence.`,
  own: [{
    at: /^src\/ui\/type-icons\.ts$/, name: 'Material Symbols', version: '', license: 'Apache-2.0',
    source: 'https://github.com/google/material-design-icons', file: 'scripts/licences/material-symbols.txt',
  }],
});

// No proxy and no key: each person talks to OnlyWorlds on their own credential
// (the parlor design sheet §4). A dev run against staging adds ?api=<base>.
export default defineConfig({
  base: '/',
  plugins: [LICENSES],
  server: {
    port: 30335,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
