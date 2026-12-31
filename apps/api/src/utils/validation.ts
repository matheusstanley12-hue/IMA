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
