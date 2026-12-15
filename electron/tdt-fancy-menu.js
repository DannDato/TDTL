import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import yauzl from 'yauzl';
import { downloadFile } from './tdt-package-files.js';

const modFiles = [
  ['fancymenu', 'Wq5SjeWM/Qx3MRra0', 'fancymenu_forge_3.7.0_MC_1.21.1.jar', 3593137, 'c8f39ab119b9f1df710fe99f9f873a8eeac6f335711aa602ba3c8fdb022dab2deab48751085c4d031a1db339a5aa502d3592001cf3e221bad52a5799b64d3202'],
  ['konkrete', 'J81TRJWm/7AWKhwaU', 'konkrete_forge_1.9.9_MC_1.21.jar', 772587, 'cd8ee8f7bd12e744aa4fc754d0e58fecd2d0297cdf744a9f458caae830132a416930a2af3248e71063c6d5d51509739900798d70e7b299344b8060bd769b8015'],
  ['melody', 'CVT4pFB2/dhnytTnF', 'melody_forge_1.0.10_MC_1.21.jar', 189827, 'ba52437f489662a2847b855b4267ce5a2040808e2efeccf58195566b33bbd360de1342dac4153b401c200e4c740f090f7cb8d988a3334b67f10db21f196f866e'],
];
const bundledModIds = new Set(modFiles.map(([id]) => id));
const modDeclaration = /^[ \t]*\[\[mods\]\][ \t]*(?:#[^\r\n]*)?$(?<fields>[\s\S]*?)(?=^[ \t]*\[|(?![\s\S]))/gm;
const modId = /^\s*modId\s*=\s*["']([^"']+)["']/m;
const titleScreen = 'net.minecraft.client.gui.screens.TitleScreen';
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
  return await readIfPresent(new URL(`../public/img/${filename}`, import.meta.url))
    ?? readFile(new URL(`../dist/img/${filename}`, import.meta.url));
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

function layoutFor(address, hasBackground) {
  const canJoinDirectly = canJoinFromFancyMenu(address);
  const action = canJoinDirectly ? 'joinserver' : 'opengui';
  const target = canJoinDirectly ? address : 'join_multiplayer_screen';
  const hidden = [
    'minecraft_logo_widget', 'minecraft_splash_widget', 'minecraft_branding_widget',
    'minecraft_realms_notification_icons_widget', 'title_screen_copyright_button',
    'mc_titlescreen_singleplayer_button', 'mc_titlescreen_multiplayer_button',
    'mc_titlescreen_realms_button', 'mc_titlescreen_options_button', 'mc_titlescreen_quit_button',
    'forge_titlescreen_mods_button',
  ];
  const left = 24;
  const secondary = [
    ['options', 'Opciones', left, 'opengui', 'options_screen'],
    ['quit', 'Salir', left + 109, 'quitgame', ''],
  ];
  // FancyMenu 3.7 identifica estos iconos por sus coordenadas en el menú de referencia de 1000×1000.
  const shortcutWidgets = [376382, 604382];
  const button = (id, label, x, y, width, height, action, value) => `element {
  element_type = custom_button
  instance_identifier = tdt_${id}
  anchor_point = mid-left
  sticky_anchor = true
  x = ${x}
  y = ${y}
  width = ${width}
  height = ${height}
  label = ${label}
  buttonaction = ${action}
  value = ${value}
}`;
  return `type = fancymenu_layout

layout-meta {
  identifier = title_screen
  is_enabled = true
}

${hasBackground ? `menu_background {
  background_type = image
  image_path = [source:local]${assetFolder}/fondo.png
  parallax = false
  slide = false
}` : ''}

customization {
  action = backgroundoptions
  keepaspectratio = true
}

element {
  element_type = image
  instance_identifier = tdt_wordmark
  anchor_point = mid-left
  sticky_anchor = true
  x = ${left}
  y = -49
  width = 215
  height = 18
  source = [source:local]${assetFolder}/logo.png
}

${button('join', 'Entrar', left, -3, 210, 24, action, target)}

${secondary.map(([id, label, x, action, value]) => button(id, label, x, 27, 101, 20, action, value)).join('\n\n')}

${shortcutWidgets.map((id, index) => `vanilla_button {
  instance_identifier = ${id}
  anchor_point = mid-left
  sticky_anchor = true
  x = ${left + index * 26}
  y = 54
  width = 20
  height = 20
}`).join('\n\n')}

${hidden.map(id => `vanilla_button {
  instance_identifier = ${id}
  anchor_point = vanilla
  is_hidden = true
}`).join('\n\n')}
`;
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

export async function configureFancyMenu(gamePath, address, backgroundUrl, fetchPackage) {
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
  for (const [section, key] of [['customization', 'show_customization_overlay'], ['tutorial', 'show_welcome_screen']]) {
    const line = `B:${key} = 'false';`;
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
  const background = await loadBackground(backgroundUrl, fetchPackage);
  if (background) await updateFile(join(assets, 'fondo.png'), background);
  await Promise.all([
    updateFile(optionsPath, options),
    updateFile(join(layouts, 'tdtl-main.txt'), layoutFor(address, Boolean(background))),
    readMenuImage('tdtLine.png').then(data => updateFile(join(assets, 'logo.png'), data)),
  ]);
}
