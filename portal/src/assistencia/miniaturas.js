import { arquivo } from "./repositorio.js";

const cache = new Map();
export async function miniatura(chamado, id) {
  const chave = chamado + "/" + id;
  if (cache.has(chave)) return cache.get(chave);
  const f = await arquivo(chamado, id);
  if (!["image/png", "image/jpeg", "image/webp"].includes(f.mime)) return null;
  const { default: sharp } = await import("sharp");
  const bytes = await sharp(f.buffer, { limitInputPixels: 64000000 })
    .rotate()
    .resize(360, 240, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();
  cache.set(chave, bytes);
  if (cache.size > 180) cache.delete(cache.keys().next().value);
  return bytes;
}
