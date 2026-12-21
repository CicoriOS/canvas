import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { mkdir, writeFile } from 'node:fs/promises';

await initWasm(await Bun.file(new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))).arrayBuffer());
const sizes = [16, 24, 32, 48, 64, 128, 256];
for (const brand of ['cicori', 'cubegarden']) {
  const svg = await Bun.file('public/canvas-' + brand + '.svg').text();
  const out = 'build/canvas/' + brand;
  await mkdir(out, { recursive: true });
  // ICO directory followed by PNG frames. Rasterize each size from the original folds.
  const directory = Buffer.alloc(6 + 16 * sizes.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  let offset = directory.length;
  const frames = sizes.map((size, i) => {
    const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
    const frame = image.render();
    const png = frame.asPng();
    frame.free();
    image.free();
    const index = 6 + i * 16;
    directory[index] = directory[index + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, index + 4);
    directory.writeUInt16LE(32, index + 6);
    directory.writeUInt32LE(png.length, index + 8);
    directory.writeUInt32LE(offset, index + 12);
    offset += png.length;
    return png;
  });
  await writeFile(out + '/icon.ico', Buffer.concat([directory, ...frames]));
}
