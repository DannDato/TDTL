export const graphicsModes = {
  auto: 'Automática',
  amd: 'AMD',
  nvidia: 'NVIDIA',
  generic: 'General',
};

export const graphicsVendorNames = { amd: 'AMD', nvidia: 'NVIDIA', intel: 'Intel' };

export function detectGraphicsVendor(info) {
  if (info?.auxAttributes?.softwareRendering || !Array.isArray(info?.gpuDevice)) return null;
  const devices = info.gpuDevice.flatMap(device => {
    const vendor = { 0x1002: 'amd', 0x10de: 'nvidia' }[device?.vendorId];
    return vendor ? [{ vendor, active: device.active === true }] : [];
  });
  if (info.auxAttributes?.optimus && devices.some(device => device.vendor === 'nvidia')) return 'nvidia';
  const active = new Set(devices.filter(device => device.active).map(device => device.vendor));
  if (active.size === 1) return [...active][0];
  const vendors = new Set(devices.map(device => device.vendor));
  if (vendors.size === 1) return [...vendors][0];
  if (!vendors.size && info.gpuDevice.some(device => device?.vendorId === 0x8086)) return 'intel';
  return null;
}

export function graphicsVendorForProfile(profile, mode, detectedGraphics) {
  if (profile !== 'calidad') return null;
  const vendor = mode === 'auto' ? detectedGraphics : mode;
  return vendor === 'amd' || vendor === 'nvidia' ? vendor : null;
}

export function graphicsRecommendation({ detectedGraphics, publishedGraphics, graphicsMode }) {
  const detected = graphicsVendorNames[detectedGraphics];
  if (publishedGraphics === 'unavailable') {
    return detected
      ? 'El launcher detectó ' + detected + '. No hay una variante de Calidad disponible para esta selección.'
      : 'No hay un perfil de Calidad disponible para esta selección.';
  }
  if (!publishedGraphics) {
    return detected
      ? 'El launcher detectó ' + detected + '. Falta comprobar qué variante de Calidad está publicada.'
      : 'El launcher no pudo confirmar qué variante de Calidad está publicada.';
  }
  if (graphicsMode !== 'auto') {
    return 'Calidad usará la variante ' + graphicsModes[publishedGraphics] + '.';
  }
  if (publishedGraphics === 'generic') {
    if (detectedGraphics === 'intel') return 'El launcher detectó Intel y eligió Calidad general.';
    return detected
      ? 'El launcher detectó ' + detected + '. Mientras no haya un ZIP para esa gráfica, usará Calidad general.'
      : 'El launcher usará Calidad general porque no pudo identificar una gráfica AMD o NVIDIA con confianza.';
  }
  return 'El launcher detectó ' + graphicsModes[publishedGraphics] + ' y eligió la mejor variante de Calidad publicada para tu gráfica.';
}
