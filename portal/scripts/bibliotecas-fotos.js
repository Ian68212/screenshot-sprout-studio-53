import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const packages = [
  { name: "libatk1.0-0", file: "libatk-1.0.so.0.24609.1", soname: "libatk-1.0.so.0",
    sha256: "909dd661e03760a9ba1529bfc772f259cec8431999ee38b7c5521186237cdd98" },
  { name: "libatk-bridge2.0-0", file: "libatk-bridge-2.0.so.0.0.0", soname: "libatk-bridge-2.0.so.0",
    sha256: "fbb07714fdd3fdee7b63fd8595053f4fa8021d8e350a5de6281c6ce7cd4f158f" },
  { name: "libatspi2.0-0", file: "libatspi.so.0.0.1", soname: "libatspi.so.0",
    sha256: "1c0332f3b712a8e5ee56800bbcab83a8f92098874094f2b0bdfd6b7fd45e8b83" },
];

// The exact Debian archives are pinned against the published package index.
function dataArchive(deb) {
  if (deb.toString("ascii", 0, 8) !== "!<arch>\n") throw Error("Formato inválido");
  for (let offset = 8; offset + 60 <= deb.length;) {
    const name = deb.toString("ascii", offset, offset + 16).trim();
    const size = Number(deb.toString("ascii", offset + 48, offset + 58).trim());
    const start = offset + 60;
    if (!Number.isSafeInteger(size) || size < 1 || start + size > deb.length) break;
    if (name === "data.tar.xz") return deb.subarray(start, start + size);
    offset = start + size + size % 2;
  }
  throw Error("Pacote sem arquivo de dados");
}

export async function preparePhotoLibraries(destination) {
  const { default: xz } = await import("xz-decompress");
  mkdirSync(destination, { recursive: true });
  for (const pkg of packages) {
    const url = "https://deb.debian.org/debian/pool/main/a/at-spi2-core/" + pkg.name + "_2.46.0-5_amd64.deb";
    const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw Error("Pacote indisponível: " + pkg.name);
    const deb = Buffer.from(await res.arrayBuffer());
    if (createHash("sha256").update(deb).digest("hex") !== pkg.sha256) throw Error("Assinatura inválida: " + pkg.name);
    const decompressed = new Response(new xz.XzReadableStream(new Blob([dataArchive(deb)]).stream()));
    const input = Buffer.from(await decompressed.arrayBuffer());
    const extract = member => execFileSync("tar", ["-xOf", "-", member], { input, timeout: 5000, maxBuffer: 1024 * 1024 });
    writeFileSync(join(destination, pkg.soname), extract("./usr/lib/x86_64-linux-gnu/" + pkg.file));
    writeFileSync(join(destination, pkg.name + ".copyright"), extract("./usr/share/doc/" + pkg.name + "/copyright"));
  }
}
