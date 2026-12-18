import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import yauzl from 'yauzl';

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
  return null;
}

async function readIfPresent(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function isFancyMenuMod(path) {
  const filename = path.split(/[\\/]/).at(-1).toLowerCase();
  if (/^fancymenu[-_]/i.test(filename)) return true;
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false }).catch(() => null);
  if (!zip) return false;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'META-INF/mods.toml' || entry.uncompressedSize > 128 * 1024) continue;
      const chunks = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
      const metadata = Buffer.concat(chunks).toString('utf8');
      return Array.from(metadata.matchAll(modDeclaration), match => modId.exec(match.groups.fields)?.[1])
        .some(id => id === 'fancymenu');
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

async function readMenuTemplate(layouts, filename) {
  const template = await readFile(join(layouts, filename));
  return template.toString('utf8').replaceAll('\r\n', '\n');
}

async function layoutFor(layouts, address, replaceBackground) {
  const layout = await readMenuTemplate(layouts, 'tdtl-main.txt');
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
  if (!replaceBackground) return updated;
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
    const template = await readMenuTemplate(layouts, 'tdt-return-to-menu.txt');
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
  const background = backgroundUrl ? await loadBackground(backgroundUrl, fetchPackage) : null;
  const layout = await layoutFor(layouts, address, Boolean(background));
  if (background) await updateFile(join(assets, 'fondo.png'), background);
  await Promise.all([
    configureDisconnectScreen(configuration, layouts, canJoinFromFancyMenu(address)),
    updateFile(optionsPath, options),
    updateFile(join(layouts, 'tdtl-main.txt'), layout),
  ]);
}

export async function stageFancyMenu(gamePath, menuPath) {
  const config = join(gamePath, 'config');
  await mkdir(config, { recursive: true });
  if (!(await lstat(config)).isDirectory()) throw new Error('La carpeta de configuración no es válida.');
  const target = join(config, 'fancymenu');
  if (!menuPath) {
    await rm(target, { recursive: true, force: true });
    return;
  }
  const source = join(menuPath, 'files', 'config', 'fancymenu');
  const staging = join(config, '.tdt-fancymenu-' + randomUUID());
  try {
    await cp(source, staging, { recursive: true, errorOnExist: true, force: false });
    await rm(target, { recursive: true, force: true });
    await rename(staging, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}