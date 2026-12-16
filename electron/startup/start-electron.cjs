const { renameSync } = require('node:fs');
const { dirname, join } = require('node:path');

if (process.platform === 'win32' && !process.env.ELECTRON_OVERRIDE_DIST_PATH) {
  // Resolving Electron downloads its distribution first if this is a fresh install.
  const dist = dirname(require('electron'));
  const swiftShader = join(dist, 'vk_swiftshader.dll');

  try {
    renameSync(swiftShader, swiftShader + '.disabled');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

require('electron/cli.js');
