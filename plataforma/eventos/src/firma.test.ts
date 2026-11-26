import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { firmar, verificarFirma } from "./firma.ts";

const secreto = "whsec_prueba";
const cuerpo = JSON.stringify({ id: "evt_1", tipo: "sucesos.alta" });
const ahora = new Date("2027-03-01T12:00:00.000Z");
const timestamp = String(Math.floor(ahora.getTime() / 1000));

describe("firma de las entregas", () => {
  it("REQ-PLA-004: la firma es HMAC-SHA256 de «timestamp.cuerpo» con el secreto de la suscripción", () => {
    const esperada = createHmac("sha256", secreto).update(`${timestamp}.${cuerpo}`).digest("hex");
    expect(firmar(secreto, timestamp, cuerpo)).toBe(`sha256=${esperada}`);
  });

  it("REQ-PLA-004: el receptor verifica la firma con el mismo secreto", () => {
    const firma = firmar(secreto, timestamp, cuerpo);
    expect(verificarFirma({ secreto, timestamp, cuerpo, firma, ahora })).toBe(true);
  });

  it("rechaza un cuerpo alterado, otro secreto, otro timestamp o una firma mal formada", () => {
    const firma = firmar(secreto, timestamp, cuerpo);
    expect(verificarFirma({ secreto, timestamp, cuerpo: `${cuerpo} `, firma, ahora })).toBe(false);
    expect(verificarFirma({ secreto: "otro", timestamp, cuerpo, firma, ahora })).toBe(false);
    expect(verificarFirma({ secreto, timestamp: String(Number(timestamp) - 1), cuerpo, firma, ahora })).toBe(false);
    expect(verificarFirma({ secreto, timestamp, cuerpo, firma: "sha256=abc", ahora })).toBe(false);
    expect(verificarFirma({ secreto, timestamp, cuerpo, firma: "", ahora })).toBe(false);
  });

  it("rechaza una entrega fuera de la tolerancia de tiempo, para que no se pueda repetir una vieja", () => {
    const firma = firmar(secreto, timestamp, cuerpo);
    const masTarde = new Date(ahora.getTime() + 301_000);
    expect(verificarFirma({ secreto, timestamp, cuerpo, firma, ahora: masTarde })).toBe(false);
    expect(verificarFirma({ secreto, timestamp, cuerpo, firma, ahora: masTarde, toleranciaSegundos: 600 })).toBe(true);
    expect(verificarFirma({ secreto, timestamp: "no-es-un-número", cuerpo, firma, ahora })).toBe(false);
  });

  it("sin hora indicada verifica contra la hora actual", () => {
    const ts = String(Math.floor(Date.now() / 1000));
    expect(verificarFirma({ secreto, timestamp: ts, cuerpo, firma: firmar(secreto, ts, cuerpo) })).toBe(true);
  });
});
