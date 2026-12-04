// The decoder worker: turns a HEIC/HEIF photo or a TIFF into a small JPEG, off Roam's window, so that a
// 12-megapixel photo doesn't hold Roam up while it is decoded. Built into extension.js as text (build.mjs)
// and started from it by decode.ts the first time such a file is drawn: nothing is fetched to run it.
// libheif (LGPL-3.0, libheif-js) and UTIF (MIT, utif2) are bundled here, nowhere else.
import libheif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import UTIF from 'utif2';

let heif: Promise<any> | null = null;

async function pixels(way: string, buf: ArrayBuffer): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  if (way === 'heif') {
    const lib = await (heif ??= (libheif as any)());
    const images: any[] = new lib.HeifDecoder().decode(new Uint8Array(buf));
    try {
      const img = images.find((i) => i.is_primary?.()) ?? images[0];
      if (!img) return null;
      const width = img.get_width(), height = img.get_height();
      const out = await new Promise<{ data: Uint8ClampedArray } | null>((done) => img.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, done));
      return out && { data: out.data, width, height };
    } finally { for (const i of images) i.free?.(); }
  }
  const ifds: any[] = (UTIF as any).decode(buf);
  // the largest page: a TIFF can carry a small picture of itself first
  const ifd = ifds.reduce((a, b) => ((b.width ?? 0) * (b.height ?? 0) > (a.width ?? 0) * (a.height ?? 0) ? b : a), ifds[0]);
  if (!ifd) return null;
  (UTIF as any).decodeImage(buf, ifd);
  if (!ifd.width || !ifd.height) return null;
  return { data: new Uint8ClampedArray((UTIF as any).toRGBA8(ifd).buffer), width: ifd.width, height: ifd.height };
}

self.onmessage = async (e: MessageEvent<{ id: number; way: string; buf: ArrayBuffer; side: number }>) => {
  const { id, way, buf, side } = e.data;
  try {
    const p = await pixels(way, buf);
    if (!p) return postMessage({ id, jpeg: null });
    const full = new OffscreenCanvas(p.width, p.height);
    full.getContext('2d')!.putImageData(new ImageData(p.data as any, p.width, p.height), 0, 0);
    const k = Math.min(1, side / Math.max(p.width, p.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k)));
    const x = c.getContext('2d')!;
    // a transparent picture on white, as Roam's page shows it
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(full, 0, 0, c.width, c.height);
    postMessage({ id, jpeg: await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 }) });
  } catch (err) { postMessage({ id, jpeg: null, error: String(err) }); }
};
