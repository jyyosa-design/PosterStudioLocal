// Streaming RGBA16 sRGB PNG. Keep the original low bits off Canvas2D.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function be(n: number) {
  return Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
}
function chunk(name: string, data = new Uint8Array(0)) {
  const type = new TextEncoder().encode(name);
  let crc = -1;
  for (const bytes of [type, data])
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return new Blob([be(data.length), type, data, be(~crc)]);
}
export function png16(width: number, height: number) {
  const stream = new CompressionStream('deflate');
  const writer = stream.writable.getWriter();
  const output = new Response(stream.readable).arrayBuffer();
  return {
    async rows(rgba: Uint16Array) {
      const count = width * 4;
      const bytes = new Uint8Array(rgba.length * 2 + rgba.length / count);
      let offset = 0;
      for (let i = 0; i < rgba.length; i++) {
        if (i % count === 0) offset++;
        bytes[offset++] = rgba[i] >>> 8;
        bytes[offset++] = rgba[i] & 255;
      }
      await writer.write(bytes);
    },
    async cancel() {
      await Promise.allSettled([writer.abort(), output]);
    },
    async finish() {
      await writer.close();
      const header = Uint8Array.of(...be(width), ...be(height), 16, 6, 0, 0, 0);
      return new Blob(
        [
          Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
          chunk('IHDR', header),
          chunk('sRGB', Uint8Array.of(0)),
          chunk('IDAT', new Uint8Array(await output)),
          chunk('IEND'),
        ],
        { type: 'image/png' },
      );
    },
  };
}
