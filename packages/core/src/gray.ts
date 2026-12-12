/** A grayscale picture. 8-bit unless `maxValue` says the stored values go higher (DICOM often uses 12 or 16 bits). */
export type Gray = { width: number; height: number; data: Uint8Array | Uint16Array; maxValue?: number };
export const maxOf = (g: Gray) => g.maxValue ?? 255;
