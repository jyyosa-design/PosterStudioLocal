import type { RawParams, RawMask } from '@poster/design-schema';
type Point = [number, number];
type Attr = Record<string, string | number | boolean>;
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
const num = (n: number) => +n.toFixed(8);
const attrs = (a: Attr) =>
  Object.entries(a)
    .map(([key, v]) => 'crs:' + key + '="' + esc(String(typeof v === 'number' ? num(v) : v)) + '"')
    .join('\n ');
const uid = () => crypto.randomUUID().replaceAll('-', '').toUpperCase();
function sequence(name: string, items: string[]) {
  return '<crs:' + name + '><rdf:Seq>' + items.join('\n') + '</rdf:Seq></crs:' + name + '>';
}
function values(name: string, items: string[]) {
  return sequence(
    name,
    items.map((v) => '<rdf:li>' + esc(v) + '</rdf:li>'),
  );
}
// XMP uses the original, unrotated sensor frame. LibRaw returns an upright image.
export function sensorPoint([x, y]: Point, turns: number): Point {
  switch (turns) {
    case 1:
      return [y, 1 - x];
    case 2:
      return [1 - x, 1 - y];
    case 3:
      return [1 - y, x];
    default:
      return [x, y];
  }
}
function bounds(a: Point, b: Point, t: number) {
  const [x, y] = sensorPoint(a, t),
    [u, v] = sensorPoint(b, t);
  return { Left: Math.min(x, u), Top: Math.min(y, v), Right: Math.max(x, u), Bottom: Math.max(y, v) };
}
function correction(m: RawMask, t: number) {
  const g = m.geometry;
  const base = {
    What: 'Correction',
    CorrectionAmount: m.density / 100,
    CorrectionActive: m.enabled,
    CorrectionName: m.name,
    CorrectionSyncID: uid(),
    LocalExposure2012: m.exposure / 4,
    LocalContrast2012: m.contrast / 100,
    LocalSaturation: m.saturation / 100,
    LocalTemperature: m.temperature / 100,
    LocalTint: m.tint / 100,
    LocalHighlights2012: m.highlights / 100,
    LocalShadows2012: m.shadows / 100,
  };
  function entry(what: string, properties: Attr, children = '', subtract = false) {
    const a = attrs({
      What: 'Mask/' + what,
      MaskActive: true,
      MaskName: m.name,
      MaskBlendMode: 0,
      MaskInverted: m.invert,
      MaskSyncID: uid(),
      MaskValue: subtract ? 0 : 1,
      MaskVersion: 1,
      ...properties,
    });
    return children
      ? '<rdf:li><rdf:Description ' + a + '>' + children + '</rdf:Description></rdf:li>'
      : '<rdf:li ' + a + '/>';
  }
  const parts: string[] = [];
  if (g.kind === 'linear') {
    const [FullX, FullY] = sensorPoint(g.from, t),
      [ZeroX, ZeroY] = sensorPoint(g.to, t);
    parts.push(entry('Gradient', { FullX, FullY, ZeroX, ZeroY }));
  } else if (g.kind === 'radial') {
    const [x, y] = g.center;
    parts.push(
      entry('CircularGradient', {
        ...bounds([x - g.rx, y - g.ry], [x + g.rx, y + g.ry], t),
        Angle: 0,
        Midpoint: 50,
        Roundness: 0,
        Feather: Math.round(m.feather),
        Flipped: true,
        Version: 2,
      }),
    );
  } else if (g.kind === 'luma') {
    const fade = m.feather / 400;
    const attr: Attr = {
      Type: 2,
      LumRange: [Math.max(0, g.low - fade), g.low, g.high, Math.min(1, g.high + fade)].map(num).join(' '),
    };
    parts.push(entry('RangeMask', {}, '<crs:CorrectionRangeMask ' + attrs({ ...attr, Version: 3 }) + '/>'));
  } else if (g.kind === 'subject' || g.kind === 'sky') {
    parts.push(
      entry('Image', {
        MaskSubType: g.kind === 'subject' ? 1 : 2,
        ReferencePoint: '0.500000 0.500000',
        ErrorReason: 0,
      }),
    );
  }
  if ('strokes' in g) {
    for (const stroke of g.strokes)
      parts.push(
        entry(
          'Paint',
          {
            MaskInverted: g.kind === 'brush' && m.invert,
            Radius: stroke.radius,
            Flow: 1,
            CenterWeight: 1 - m.feather / 100,
          },
          values(
            'Dabs',
            stroke.points.map((p) => 'd ' + sensorPoint(p, t).map(num).join(' ')),
          ),
          stroke.erase,
        ),
      );
  }
  if (!parts.length) return '';
  return (
    '<rdf:li><rdf:Description ' +
    attrs(base) +
    '>' +
    sequence('CorrectionMasks', parts) +
    '</rdf:Description></rdf:li>'
  );
}
export function sidecar(a: RawParams, stars = 0, t = 0) {
  const [x, y, w, h] = a.crop;
  const box = bounds([x, y], [x + w, y + h], t);
  const crop = x !== 0 || y !== 0 || w !== 1 || h !== 1;
  const settings: Attr = {
    Version: '16.0',
    ProcessVersion: '15.4',
    HasSettings: 'True',
    HasCrop: crop ? 'True' : 'False',
    WhiteBalance: 'As Shot',
    Exposure2012: a.exposure,
    Contrast2012: Math.round(a.contrast),
    Highlights2012: Math.round(a.highlights),
    Shadows2012: Math.round(a.shadows),
    Whites2012: Math.round(a.whites),
    Blacks2012: Math.round(a.blacks),
    Vibrance: Math.round(a.vibrance),
    Saturation: Math.round(a.saturation),
    ConvertToGrayscale: a.monochrome ? 'True' : 'False',
    Sharpness: Math.round(a.sharpness),
    SharpenEdgeMasking: Math.round(a.edgeMasking),
    LuminanceSmoothing: Math.round(a.denoise),
    ColorNoiseReduction: Math.round(a.colorNoise),
    ToneCurveName2012: 'Custom',
    SplitToningShadowHue: Math.round(a.gradeShadows[0]),
    SplitToningShadowSaturation: Math.round(a.gradeShadows[1]),
    SplitToningHighlightHue: Math.round(a.gradeHighlights[0]),
    SplitToningHighlightSaturation: Math.round(a.gradeHighlights[1]),
    ColorGradeMidtoneHue: Math.round(a.gradeMidtones[0]),
    ColorGradeMidtoneSat: Math.round(a.gradeMidtones[1]),
    SplitToningBalance: Math.round(a.balance),
  };
  if (crop)
    Object.assign(settings, {
      CropLeft: box.Left,
      CropRight: box.Right,
      CropTop: box.Top,
      CropBottom: box.Bottom,
      CropAngle: 0,
      CropConstrainToWarp: 0,
    });
  const bands = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
  a.hsl.forEach((triplet, i) =>
    triplet.forEach(
      (v, j) => (settings[['Hue', 'Saturation', 'Luminance'][j] + 'Adjustment' + bands[i]] = Math.round(v)),
    ),
  );
  const curves = [a.rgb, a.red, a.green, a.blue]
    .map((points, i) =>
      values(
        'ToneCurvePV2012' + ['', 'Red', 'Green', 'Blue'][i],
        points.map(([u, v]) => Math.round(u) + ', ' + Math.round(v)),
      ),
    )
    .join('\n');
  const masks = a.masks.map((m) => correction(m, t)).filter(Boolean);
  // Keep the camera's measured WB. A uniform editable adjustment avoids inventing an absolute Kelvin value.
  if (a.temperature || a.tint)
    masks.unshift(
      correction(
        {
          name: '相对白平衡',
          enabled: true,
          invert: false,
          feather: 0,
          density: 100,
          geometry: { kind: 'linear', from: [0, 0], to: [0, -1] },
          temperature: a.temperature,
          tint: a.tint,
          exposure: 0,
          contrast: 0,
          highlights: 0,
          shadows: 0,
          saturation: 0,
        },
        t,
      ),
    );
  const orientation = a.turns ? ' tiff:Orientation="' + [1, 6, 3, 8][(t + a.turns) % 4] + '"' : '';
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="${stars}"${orientation}
 ${attrs(settings)}>
${curves}
${masks.length ? sequence('MaskGroupBasedCorrections', masks) : ''}
</rdf:Description></rdf:RDF></x:xmpmeta>\n`;
}
