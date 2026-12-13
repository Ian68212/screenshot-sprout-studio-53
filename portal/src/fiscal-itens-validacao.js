// Item details belong to the invoice preparation. Saving them never generates or
// transmits XML, changes the shared product record, or moves warehouse balances.
export const LIMITE_ITENS_BYTES = 512000;
const blocked = new Set(["__proto__", "prototype", "constructor"]);
function safeValue(value, depth = 0) {
  if (depth > 7) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 8000;
  if (Array.isArray(value)) return value.length <= 100 && value.every(v => safeValue(v, depth + 1));
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  return entries.length <= 180 && entries.every(([key, val]) => key.length <= 100 && !blocked.has(key) && safeValue(val, depth + 1));
}
export function validarItensPreparacao(raw) {
  if (typeof raw !== "string" || Buffer.byteLength(raw) > LIMITE_ITENS_BYTES) return false;
  const text = raw.trim();
  // Historical preparations also contain human-readable item lines. Keep them
  // readable until the operator explicitly transcribes them into structured rows.
  if (!text.startsWith("[")) return text.length <= 16000;
  try {
    const items = JSON.parse(text);
    return Array.isArray(items) && items.length <= 100 && items.every(item => item && !Array.isArray(item) && typeof item === "object" && safeValue(item));
  } catch { return false; }
}
