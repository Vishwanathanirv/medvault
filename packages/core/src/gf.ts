/** Arithmetic in GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1, shared by the error-correcting code and the key splitter. */
export const EXP = new Uint8Array(512);
export const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
export const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
export const div = (a: number, b: number) => {
  if (b === 0) throw new RangeError("Division by zero in GF(256)");
  return a === 0 ? 0 : EXP[(LOG[a] + 255 - LOG[b]) % 255];
};
export const inv = (a: number) => div(1, a);
