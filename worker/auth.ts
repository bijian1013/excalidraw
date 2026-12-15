/**
 * AI Builder Lesson 2 — shared auth helpers.
 */

/** Constant-time string comparison (Cloudflare's crypto.subtle extension). */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.byteLength !== bb.byteLength) return false;
  return (
    crypto.subtle as unknown as {
      timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean;
    }
  ).timingSafeEqual(ab, bb);
}
