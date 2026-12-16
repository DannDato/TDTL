function describeMod(mod, minecraftVersion) {
  const file = mod.fileName.split('/').at(-1).replace(/\.jar$/i, '');
  const normalized = file
    .replace(/[-_ ]mc(?:minecraft)?[-_ ]?\d+(?:\.\d+){1,2}(?=[+_-]|$)/gi, '')
    .replace(/[-_ ](?:neoforge|forge|fabric|quilt)(?=[+_-]|$)/gi, '');
  const match = /[-_ ]v?(\d+(?:\.\d+)+(?:-(?:alpha|beta|rc|pre|snapshot)[.\d]*)?)/i;
  let versionMatch = match.exec(normalized);
  if (versionMatch && versionMatch[1] === minecraftVersion) {
    const rest = normalized.slice(versionMatch.index + versionMatch[0].length);
    const next = match.exec(rest);
    if (next) versionMatch = { 0: next[0], 1: next[1], index: versionMatch.index };
  }
  return {
    ...mod,
    key: versionMatch ? normalized.slice(0, versionMatch.index).toLowerCase().replace(/[-_ ]+/g, '-') : null,
    version: versionMatch?.[1] ?? null,
  };
}

function lists(details, includeVisual) {
  return [...details.commonMods, ...details.launcherMods, ...(includeVisual ? details.visualMods : [])]
    .map(mod => describeMod(mod, details.minecraftVersion));
}

function contentChanged(previous, next) {
  return (previous.revision && next.revision && previous.revision !== next.revision) ||
    (Number.isInteger(previous.crc32) && Number.isInteger(next.crc32) && previous.crc32 !== next.crc32) ||
    (Number.isFinite(previous.sizeBytes) && Number.isFinite(next.sizeBytes) && previous.sizeBytes !== next.sizeBytes);
}

const display = ({ fileName, version }) => ({ fileName, version });

export function compareInstallationMods(installed, published) {
  const complete = installed.visualMods !== null && published.visualMods !== null;
  const before = lists(installed, complete);
  const after = lists(published, complete);
  const remainingBefore = new Set(before);
  const remainingAfter = new Set(after);
  const changed = [];

  function pair(previous, next, renamed) {
    remainingBefore.delete(previous);
    remainingAfter.delete(next);
    if (renamed || contentChanged(previous, next)) changed.push({ from: display(previous), to: display(next) });
  }

  const exact = new Map(after.map(mod => [mod.fileName.toLowerCase(), mod]));
  for (const previous of before) {
    const next = exact.get(previous.fileName.toLowerCase());
    if (remainingAfter.has(next)) pair(previous, next, false);
  }

  function group(mods) {
    const groups = new Map();
    for (const mod of mods) {
      if (!mod.key) continue;
      const entries = groups.get(mod.key) ?? [];
      entries.push(mod);
      groups.set(mod.key, entries);
    }
    return groups;
  }

  const previousGroups = group(remainingBefore);
  const nextGroups = group(remainingAfter);
  for (const [key, previous] of previousGroups) {
    const next = nextGroups.get(key);
    if (previous.length === 1 && next?.length === 1) pair(previous[0], next[0], true);
  }

  return {
    complete,
    added: Array.from(remainingAfter, display),
    removed: Array.from(remainingBefore, display),
    changed,
  };
}
