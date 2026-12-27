// A round-scoped image readback check. No project pixels, no network, and
// no answer in the text block. Passing only proves this sample was decoded.
const palette = [
  ['R', '#ff0000'],
  ['G', '#00c000'],
  ['B', '#0040ff'],
  ['Y', '#ffdf00'],
] as const;
export class VisionProbe {
  private answer?: string;
  state: 'untested' | 'waiting' | 'matched' | 'unavailable' | 'mismatch' = 'untested';

  check(value: unknown) {
    if (value === 'start') {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 96;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 384, 96);
      const indexes = crypto.getRandomValues(new Uint8Array(4));
      this.answer = Array.from(indexes, (i, n) => {
        const [letter, color] = palette[i % 4];
        ctx.fillStyle = color;
        ctx.fillRect(n * 96 + 6, 6, 84, 84);
        return letter;
      }).join('');
      this.state = 'waiting';
      return {
        visualProbe: this.state,
        previewSource: 'calibration',
        previewMime: 'image/png',
        preview: canvas.toDataURL('image/png').split(',')[1],
        instruction:
          'Reply via visualProbe with four color initials, left to right (R red, G green, B blue, Y yellow). Repeats possible. If no image say unavailable. This is not a design preview.',
      };
    }
    if (!this.answer || typeof value !== 'string' || !(/^[RGBY]{4}$/.test(value) || value === 'unavailable'))
      throw Error('请先请求本轮看图检查，再回传四个色块的首字母或 unavailable');
    this.state = value === 'unavailable' ? 'unavailable' : value === this.answer ? 'matched' : 'mismatch';
    this.answer = undefined;
    return { visualProbe: this.state };
  }
}
