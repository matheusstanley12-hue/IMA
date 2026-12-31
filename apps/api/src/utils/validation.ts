const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | undefined | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Checks whether a buffer looks like a real Excel container:
 * - XLSX/XLSM/ODS (ZIP header: 50 4B 03 04 / 05 06 / 07 08)
 * - Legacy XLS (OLE2 CFB header: D0 CF 11 E0 A1 B1 1A E1)
 */
export function isValidExcelBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 8) return false;
  const isZip =
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
  const isOle2 =
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1;
  return isZip || isOle2;
}

const ALLOWED_MEDIA_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/pdf': '.pdf',
};

export function getAllowedMediaExt(mimeType: string): string | null {
  const normalized = String(mimeType || '').split(';')[0].trim().toLowerCase();
  return ALLOWED_MEDIA_MIME_TO_EXT[normalized] ?? null;
}

export function sanitizeUploadBaseName(rawName: string, forcedExt: string): string {
  const base = String(rawName || 'arquivo')
    .replace(/^.*[/\\]/, '')
    .replace(/\.[^.]*$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 48);
  return `${base || 'arquivo'}${forcedExt}`;
}

export function isValidMediaMagicBytes(buf: Buffer, ext: string): boolean {
  if (!buf || buf.length < 4) return false;
  switch (ext) {
    case '.jpg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case '.png':
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      );
    case '.webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case '.pdf':
      return buf.subarray(0, 4).toString('ascii') === '%PDF';
    case '.webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    case '.mp4':
      return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
    default:
      return false;
  }
}

export function isValidSignatureDataUrl(value: string, maxBytes = 1024 * 1024): boolean {
  if (typeof value !== 'string') return false;
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return false;
  const approxBytes = Math.ceil((match[2].replace(/\s+/g, '').length * 3) / 4);
  return approxBytes > 0 && approxBytes <= maxBytes;
}

const SENSITIVE_KEY_REGEX = /(pass|secret|token|apikey|api_key|authorization|credential)/i;

export function redactSecrets(input: unknown, depth = 0): unknown {
  if (depth > 6 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.map((v) => redactSecrets(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_REGEX.test(k) && v !== null && v !== undefined && v !== '') {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSecrets(v, depth + 1);
    }
  }
  return out;
}
