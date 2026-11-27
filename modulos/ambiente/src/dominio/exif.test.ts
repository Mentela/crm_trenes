import { describe, expect, it } from "vitest";
import { jpegConExif, jpegSinExif, pngMinimo } from "../pruebas.test-utils.ts";
import { leerExif } from "./exif.ts";

describe("leerExif", () => {
  it("REQ-AMB-001: lee la fecha original, el desfase y la posición GPS de un JPEG little endian", () => {
    const datos = leerExif(
      jpegConExif({ fechaHora: "2027:01:10 10:30:15", desfase: "-03:00", posicion: { lat: -26.8241, lon: -65.2226 } }),
    );
    expect(datos.fechaHora).toBe("2027-01-10T10:30:15");
    expect(datos.desfase).toBe("-03:00");
    expect(datos.posicion?.lat).toBeCloseTo(-26.8241, 5);
    expect(datos.posicion?.lon).toBeCloseTo(-65.2226, 5);
  });

  it("REQ-AMB-001: lee también un EXIF big endian, con hemisferio norte y este", () => {
    const datos = leerExif(
      jpegConExif({ fechaHora: "2026:12:01 08:00:00", posicion: { lat: 10.5, lon: 20.25 }, bigEndian: true }),
    );
    expect(datos).toMatchObject({ fechaHora: "2026-12-01T08:00:00" });
    expect(datos.desfase).toBeUndefined();
    expect(datos.posicion?.lat).toBeCloseTo(10.5, 5);
    expect(datos.posicion?.lon).toBeCloseTo(20.25, 5);
  });

  it("solo la fecha, sin GPS; o solo el GPS, sin fecha", () => {
    expect(leerExif(jpegConExif({ fechaHora: "2027:01:10 10:30:15" }))).toEqual({ fechaHora: "2027-01-10T10:30:15" });
    expect(Object.keys(leerExif(jpegConExif({ posicion: { lat: -30, lon: -60 } })))).toEqual(["posicion"]);
  });

  it("una fecha o un desfase con formato extraño no se toman", () => {
    expect(leerExif(jpegConExif({ fechaHora: "10/01/2027 10:30:15", desfase: "GMT-3" }))).toEqual({});
  });

  it("un JPEG sin EXIF, un PNG o bytes cualquiera no traen datos de captura", () => {
    expect(leerExif(jpegSinExif())).toEqual({});
    expect(leerExif(pngMinimo())).toEqual({});
    expect(leerExif(new Uint8Array([]))).toEqual({});
  });

  it("un EXIF truncado o con un orden de bytes desconocido no rompe: queda sin datos", () => {
    const foto = jpegConExif({ fechaHora: "2027:01:10 10:30:15", posicion: { lat: -30, lon: -60 } });
    expect(leerExif(foto.subarray(0, 40))).toEqual({});
    const desconocido = foto.slice();
    desconocido[12] = 0x58; // «XI» en lugar de «II»
    expect(leerExif(desconocido)).toEqual({});
  });
});
