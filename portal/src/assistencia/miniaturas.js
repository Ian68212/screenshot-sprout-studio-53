import { arquivo } from "./repositorio.js";

import { laudoIlustrado } from "./laudo-ilustrado.js";

const cache = new Map();
function guardar(chave, bytes) {
  cache.set(chave, bytes);
  if (cache.size > 180) cache.delete(cache.keys().next().value);
  return bytes;
}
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
  return guardar(chave, bytes);
}

export async function miniaturaLaudo(id, reg, publicDir) {
  const chave = "laudo/" + id + "/" + reg.id;
  if (cache.has(chave)) return cache.get(chave);
  const { default: sharp } = await import("sharp");
  async function fotoPequena(chamado, foto) {
    const original = await arquivo(chamado, foto);
    const buffer = await sharp(original.buffer, { limitInputPixels: 64000000 })
      .resize(400, 300, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78 })
      .toBuffer();
    return { ...original, mime: "image/jpeg", buffer };
  }
  const svg = await laudoIlustrado(id, reg, publicDir, null, fotoPequena, "miniatura");
  return guardar(chave, await sharp(svg).resize({ height: 300 }).webp({ quality: 82 }).toBuffer());
}
