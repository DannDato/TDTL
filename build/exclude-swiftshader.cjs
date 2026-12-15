const { rm } = require('node:fs/promises');
const { join } = require('node:path');

module.exports = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName !== 'win32') return;

  // Remove Electron's optional software Vulkan backend before signing and archiving.
  await Promise.all(
    ['vk_swiftshader.dll', 'vk_swiftshader.dll.disabled', 'vk_swiftshader_icd.json']
      .map(file => rm(join(appOutDir, file), { force: true }))
  );
};
