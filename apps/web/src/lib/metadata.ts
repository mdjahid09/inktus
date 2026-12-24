export interface TokenMetadata {
  description?: string;
  image?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
}

const MAX_METADATA_BYTES = 16_384;
export { MAX_METADATA_BYTES };

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Encode metadata as an onchain `data:` URI (no IPFS dependency). */
export function encodeMetadata(meta: TokenMetadata): string {
  const clean: TokenMetadata = {};
  for (const [k, v] of Object.entries(meta)) {
    if (typeof v === "string" && v.trim()) clean[k as keyof TokenMetadata] = v.trim();
  }
  return `data:application/json;base64,${utf8ToBase64(JSON.stringify(clean))}`;
}

export function byteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

/** Synchronously decode `data:` JSON URIs. Returns undefined for remote URIs. */
export function decodeMetadata(uri: string | undefined): TokenMetadata | undefined {
  if (!uri) return {};
  try {
    if (uri.startsWith("data:application/json;base64,")) {
      return sanitize(JSON.parse(base64ToUtf8(uri.slice("data:application/json;base64,".length))));
    }
    if (uri.startsWith("data:application/json,")) {
      return sanitize(JSON.parse(decodeURIComponent(uri.slice("data:application/json,".length))));
    }
    if (uri.trim().startsWith("{")) return sanitize(JSON.parse(uri));
  } catch {
    return {};
  }
  return undefined;
}

export function resolveUri(uri: string): string {
  if (uri.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${uri.slice(7)}`;
  return uri;
}

const SAFE_RASTER_DATA_URI = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function safeUrl(v: unknown, allowData = false): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  if (allowData && SAFE_RASTER_DATA_URI.test(v)) return v;
  if (v.startsWith("ipfs://")) return resolveUri(v);
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function sanitize(raw: unknown): TokenMetadata {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  return {
    description: typeof r.description === "string" ? r.description.slice(0, 1000) : undefined,
    image: safeUrl(r.image, true),
    website: safeUrl(r.website),
    twitter: safeUrl(r.twitter),
    telegram: safeUrl(r.telegram),
  };
}

/** Resize an uploaded image to a small square WebP data URL so it fits onchain cheaply. */
export async function imageFileToDataUrl(file: File, size = 128, quality = 0.8): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unsupported");
    // center-crop to square
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    let data = canvas.toDataURL("image/webp", quality);
    if (!data.startsWith("data:image/webp")) data = canvas.toDataURL("image/jpeg", quality);
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}
