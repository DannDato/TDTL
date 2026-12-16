import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import yauzl from 'yauzl';
import { downloadFile } from '../downloads/tdt-file-download.js';

const modFiles = [
  ['fancymenu', 'Wq5SjeWM/Qx3MRra0', 'fancymenu_forge_3.7.0_MC_1.21.1.jar', 3593137, 'c8f39ab119b9f1df710fe99f9f873a8eeac6f335711aa602ba3c8fdb022dab2deab48751085c4d031a1db339a5aa502d3592001cf3e221bad52a5799b64d3202'],
  ['konkrete', 'J81TRJWm/7AWKhwaU', 'konkrete_forge_1.9.9_MC_1.21.jar', 772587, 'cd8ee8f7bd12e744aa4fc754d0e58fecd2d0297cdf744a9f458caae830132a416930a2af3248e71063c6d5d51509739900798d70e7b299344b8060bd769b8015'],
  ['melody', 'CVT4pFB2/dhnytTnF', 'melody_forge_1.0.10_MC_1.21.jar', 189827, 'ba52437f489662a2847b855b4267ce5a2040808e2efeccf58195566b33bbd360de1342dac4153b401c200e4c740f090f7cb8d988a3334b67f10db21f196f866e'],
];
const bundledModIds = new Set(modFiles.map(([id]) => id));
const modDeclaration = /^[ \t]*\[\[mods\]\][ \t]*(?:#[^\r\n]*)?$(?<fields>[\s\S]*?)(?=^[ \t]*\[|(?![\s\S]))/gm;
const modId = /^\s*modId\s*=\s*["']([^"']+)["']/m;
const titleScreen = 'net.minecraft.client.gui.screens.TitleScreen';
const multiplayerScreen = 'join_multiplayer_screen';
const disconnectScreen = 'tdt_return_to_menu';
const assetFolder = 'config/fancymenu/assets/tdtl';
const maxBackgroundSize = 8 * 1024 * 1024;

export function parseBackgroundUrl(input) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  const url = URL.parse(input);
  if (url?.protocol !== 'https:' || url.username || url.password || url.hash || !/\.(png|jpe?g)$/i.test(url.pathname)) return null;
  return url.href;
}

async function loadBackground(url, fetchPackage) {
  const { nativeImage } = await import('electron');
  const decode = (bytes) => {
    const image = nativeImage.createFromBuffer(bytes);
    return image.isEmpty() ? null : image.toPNG();
  };
  if (parseBackgroundUrl(url) && fetchPackage) {
    try {
      const response = await fetchPackage(url, { redirect: 'error', signal: AbortSignal.timeout(6500) });
      if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBackgroundSize) {
        await response.body?.cancel();
        throw new Error('Imagen no disponible.');
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxBackgroundSize) throw new Error('Imagen demasiado grande.');
        chunks.push(chunk);
      }
      const png = decode(Buffer.concat(chunks, size));
      if (png) return png;
      throw new Error('Los datos descargados no forman una imagen válida.');
    } catch (error) {
      console.warn('No se pudo cargar el fondo de la versión:', error.message);
    }
  }
  return decode(await readMenuImage('fondo.png'));
}

async function readIfPresent(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function readMenuImage(filename) {
  return await readIfPresent(new URL(`../../public/img/${filename}`, import.meta.url))
    ?? readFile(new URL(`../../dist/img/${filename}`, import.meta.url));
}

export function describeFancyMenuMods(minecraftVersion) {
  return minecraftVersion === '1.21.1' ? modFiles.map(([, , fileName, sizeBytes]) => ({ fileName, sizeBytes })) : [];
}

export async function getFancyMenuMods({ forge, resourcePath, fetchPackage }) {
  if (forge.minecraft !== '1.21.1') return [];
  const cache = join(resourcePath, 'tdt-menu');
  await mkdir(cache, { recursive: true });
  const signal = AbortSignal.timeout(120_000);
  return Promise.all(modFiles.map(async ([, id, filename, size, checksum]) => {
    const file = join(cache, filename);
    const previous = await readIfPresent(file);
    if (previous?.length !== size || createHash('sha512').update(previous).digest('hex') !== checksum) {
      const [project, release] = id.split('/');
      const url = new URL(`https://cdn.modrinth.com/data/${project}/versions/${release}/${filename}`);
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await downloadFile(fetchPackage, url, temporary, { sizeBytes: size, checksum, checksumAlgorithm: 'sha512' }, signal, () => {});
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    }
    return { name: 'mods/' + filename, path: file, size };
  }));
}

export async function isFancyMenuMod(path) {
  const filename = path.split(/[\\/]/).at(-1).toLowerCase();
  if (modFiles.some(([, , bundledName]) => bundledName.toLowerCase() === filename)) return true;
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false }).catch(() => null);
  if (!zip) return false;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'META-INF/mods.toml' || entry.uncompressedSize > 128 * 1024) continue;
      const chunks = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
      const metadata = Buffer.concat(chunks).toString('utf8');
      return Array.from(metadata.matchAll(modDeclaration), match => modId.exec(match.groups.fields)?.[1])
        .some(id => bundledModIds.has(id));
    }
    return false;
  } finally {
    zip.close();
  }
}

export function canJoinFromFancyMenu(address) {
  // FancyMenu 3.7 splits its join target at the first colon, so IPv6 uses the server list.
  return typeof address === 'string' && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(address);
}

async function readMenuTemplate(filename) {
  const template = await readIfPresent(new URL(`../../public/fancymenu/${filename}`, import.meta.url))
    ?? await readFile(new URL(`../../dist/fancymenu/${filename}`, import.meta.url));
  return template.toString('utf8').replaceAll('\r\n', '\n');
}

async function layoutFor(address) {
  const layout = await readMenuTemplate('tdtl-main.txt');
  const direct = canJoinFromFancyMenu(address);
  const action = direct ? 'joinserver' : 'opengui';
  const target = direct ? address : multiplayerScreen;
  const buttons = [...layout.matchAll(/^element[ \t]*\{[\s\S]*?^\}/gm)].filter(([block]) =>
    /^[ \t]*element_type[ \t]*=[ \t]*custom_button[ \t]*$/m.test(block));
  const managedButton = buttons.find(([block]) => /^[ \t]*instance_identifier[ \t]*=[ \t]*tdt_join[ \t]*$/m.test(block));
  const labeledButtons = buttons.filter(([block]) => /^[ \t]*label[ \t]*=[ \t]*Entrar[ \t]*$/m.test(block));
  const button = managedButton ?? (labeledButtons.length === 1 ? labeledButtons[0] : null);
  if (!button) throw new Error('La plantilla de FancyMenu requiere un botón Entrar.');

  const [block] = button;
  const script = /^([ \t]*(?:\[executable_action_instance:[^\]\n]+\][ \t]*)?)\[action_type:(?:joinserver|opengui)\][ \t]*=[^\n]*$/m;
  const legacy = /^[ \t]*(?:buttonaction|value)[ \t]*=.*\n/gm;
  const configured = script.test(block)
    ? block.replace(script, (_, prefix) => `${prefix}[action_type:${action}] = ${target}`)
    : block.replace(legacy, '').replace(/}$/, `  buttonaction = ${action}\n  value = ${target}\n}`);
  const background = /^menu_background[ \t]*\{([\s\S]*?)^\}/m;
  const updated = layout.replace(block, () => configured);
  const image = `  background_type = image\n  image_path = [source:local]${assetFolder}/fondo.png\n`;
  return background.test(updated)
    ? updated.replace(background, (_, fields) => `menu_background {\n${image}${fields.replace(/^[ \t]*(?:background_type|image_path)[ \t]*=.*\n/gm, '').replace(/^\n/, '')}}`)
    : `${updated.trimEnd()}\n\nmenu_background {\n${image}}\n`;
}

async function updateFile(path, value) {
  const contents = Buffer.from(value);
  if ((await readIfPresent(path))?.equals(contents)) return;
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function configureDisconnectScreen(configuration, layouts, enabled) {
  const path = join(configuration, 'custom_gui_screens.txt');
  const previous = (await readIfPresent(path))?.toString('utf8');
  if (!previous && !enabled) return;

  const gui = new RegExp(`^custom_gui[ \\t]*\\{[^}]*^\\s*identifier[ \\t]*=[ \\t]*${disconnectScreen}[ \\t]*\\r?$[^}]*\\}\\r?\\n?`, 'gm');
  const overrides = /^overridden_screens[ \t]*\{([^}]*)\}/m;
  const managedOverride = new RegExp(`^[ \\t]*${multiplayerScreen}[ \\t]*=[ \\t]*${disconnectScreen}[ \\t]*\\r?\\n`, 'gm');
  const multiplayerOverride = new RegExp(`^[ \\t]*${multiplayerScreen}[ \\t]*=.*(?:\\r?\\n|$)`, 'gm');
  let settings = (previous ?? 'type = custom_gui_screens\n').replace(gui, '');
  if (!overrides.test(settings) && enabled) settings += '\n\noverridden_screens {\n}\n';
  settings = settings.replace(overrides, (_, entries) => {
    const remaining = entries.replace(enabled ? multiplayerOverride : managedOverride, '');
    const entry = enabled ? `  ${multiplayerScreen} = ${disconnectScreen}\n` : '';
    return `overridden_screens {${remaining}${entry}}`;
  });

  const layout = join(layouts, 'tdt-return-to-menu.txt');
  if (enabled) {
    settings = `${settings.trimEnd()}\n\ncustom_gui {
  identifier = ${disconnectScreen}
  title = Tierra de Todos
  allow_esc = false
}\n`;
    const template = await readMenuTemplate('tdt-return-to-menu.txt');
    const identifier = /(^layout-meta[ \t]*\{[^}]*?^[ \t]*identifier[ \t]*=[ \t]*)[^\n]+/m;
    if (!identifier.test(template)) throw new Error('La plantilla de regreso de FancyMenu requiere un identificador de pantalla.');
    await updateFile(layout, template.replace(identifier, (_, prefix) => prefix + disconnectScreen));
  } else {
    await rm(layout, { force: true });
  }
  await updateFile(path, settings);
}

export async function configureFancyMenu(gamePath, address, backgroundUrl, fetchPackage, { modpackMode = false } = {}) {
  const configuration = join(gamePath, 'config', 'fancymenu');
  const assets = join(gamePath, assetFolder);
  const layouts = join(configuration, 'customization');
  await Promise.all([mkdir(assets, { recursive: true }), mkdir(layouts, { recursive: true })]);
  const screens = join(configuration, 'customizablemenus.txt');
  const existing = (await readIfPresent(screens))?.toString('utf8') ?? 'type = customizablemenus\n';
  if (!existing.includes(titleScreen)) {
    await updateFile(screens, `${existing.trimEnd()}\n\n${titleScreen} {\n}\n`);
  }
  const optionsPath = join(configuration, 'options.txt');
  let options = (await readIfPresent(optionsPath))?.toString('utf8') ?? '';
  for (const [section, key, value] of [
    ['customization', 'modpack_mode', modpackMode],
    ['customization', 'show_customization_overlay', false],
    ['tutorial', 'show_welcome_screen', false],
  ]) {
    const line = `B:${key} = '${value}';`;
    const setting = new RegExp(`^B:${key}\\s*=.*$`, 'm');
    const heading = `##[${section}]`;
    if (setting.test(options)) {
      options = options.replace(setting, line);
    } else if (options.includes(heading)) {
      options = options.replace(heading, `${heading}\n${line}`);
    } else {
      options += `\n${heading}\n\n${line}\n`;
    }
  }
  const [layout, background] = await Promise.all([layoutFor(address), loadBackground(backgroundUrl, fetchPackage)]);
  for (const directory of ['public', 'dist']) {
    try {
      await cp(new URL(`../../${directory}/fancymenu/assets/`, import.meta.url), assets, { recursive: true });
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (background) await updateFile(join(assets, 'fondo.png'), background);
  await Promise.all([
    configureDisconnectScreen(configuration, layouts, canJoinFromFancyMenu(address)),
    updateFile(optionsPath, options),
    updateFile(join(layouts, 'tdtl-main.txt'), layout),
    readMenuImage('tdtLine.png').then(data => updateFile(join(assets, 'logo.png'), data)),
  ]);
}
