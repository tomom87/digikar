import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import webExtension from 'vite-plugin-web-extension';

const STATIC_EXTENSION_ASSETS = [
  'icon16.png',
  'icon32.png',
  'icon48.png',
  'icon128.png',
];

function copyStaticExtensionAssets(): PluginOption {
  let rootDir = '';
  let outDir = '';

  return {
    name: 'copy-static-extension-assets',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (process.env.VITE_PLUGIN_WEB_EXTENSION_CHILD_BUILD === 'true') return;

      for (const asset of STATIC_EXTENSION_ASSETS) {
        const source = path.resolve(rootDir, 'public', asset);
        const target = path.resolve(outDir, asset);
        if (!fs.existsSync(source)) continue;

        fs.mkdirSync(path.dirname(target), { recursive: true });

        if (fs.existsSync(target)) {
          const sourceBytes = fs.readFileSync(source);
          const targetBytes = fs.readFileSync(target);
          if (Buffer.compare(sourceBytes, targetBytes) === 0) continue;
        }

        fs.copyFileSync(source, target);
      }
    },
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    copyStaticExtensionAssets(),
    webExtension({
      manifest: 'manifest.json',
      additionalInputs: [
        'src/popup.html',
        'src/background.ts'
      ],
      // disableAutoLaunch: true,
    }),
  ],
});
