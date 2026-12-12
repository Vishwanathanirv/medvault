import { describe, expect, it } from "vitest";
import { ctPhantom, deidentify, importDicom, isDicom, parseDicom, readPixels, reidentify, writeDicom, writePixels } from "../src/index";

describe("DICOM", () => {
  const file = writeDicom({ pixels: ctPhantom(96, 4), width: 96, height: 96, patientName: "Rao^Arjun", patientId: "AR-9", birthDate: "19700101" });

  it("parses what it writes", () => {
    expect(isDicom(file)).toBe(true);
    const info = parseDicom(file);
    expect(info).toMatchObject({ rows: 96, columns: 96, bitsAllocated: 16, bitsStored: 12, signed: false, modality: "CT", transferSyntax: "1.2.840.10008.1.2.1" });
    expect(info.rescale).toEqual({ slope: 1, intercept: -1024 });
    expect(readPixels(file, info).maxValue).toBe(4095);
  });

  it("de-identifies in place and re-identifies to the identical file", () => {
    const info = parseDicom(file);
    const { file: anon, removed } = deidentify(file, info);
    expect(anon.length).toBe(file.length);
    expect(new TextDecoder("latin1").decode(anon)).not.toContain("Rao^Arjun");
    expect(removed.map((r) => r.tag)).toEqual(expect.arrayContaining(["00100010", "00100020", "00100030"]));
    expect(reidentify(anon, removed)).toEqual(file);
  });

  it("round-trips signed pixels and leaves bits above Bits Stored alone", () => {
    const px = new Uint16Array(64 * 64).map((_, i) => ((i % 300) - 150) & 0xffff);
    const signed = writeDicom({ pixels: px, width: 64, height: 64, bitsStored: 16, signed: true });
    const info = parseDicom(signed);
    const g = readPixels(signed, info);
    expect(g.data[0]).toBe(-150 + 32768);
    expect(writePixels(signed, info, g)).toEqual(signed);
  });

  it("turns the pixels into a plain 8-bit picture and names, but never carries, the identifying fields", () => {
    const r = importDicom(file);
    expect(r.raster.channels).toBe(1);
    expect(r.raster.width).toBe(96);
    expect(r.removed).toEqual(expect.arrayContaining(["Patient's Name", "Patient ID", "Patient's Birth Date"]));
    expect(new TextDecoder("latin1").decode(r.raster.data)).not.toContain("Rao");
    expect(r.reduced).toBe(true);
  });

  it("rejects truncated and non-DICOM input", () => {
    expect(() => parseDicom(file.slice(0, 300))).toThrow(/truncated|pixel data/i);
    expect(() => parseDicom(new Uint8Array(400))).toThrow(/DICM/);
  });
});
