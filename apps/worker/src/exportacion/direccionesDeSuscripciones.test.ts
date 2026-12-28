// Qué queda de la dirección de un sistema suscripto (T1-562; REQ-PLA-011; Ley 25.326, art. 9). El paquete entero, contra
// PostgreSQL, está en direccionesEnElPaquete.test.ts.
import type { Manifiesto } from "@crm/db";
import { describe, expect, it } from "vitest";
import { comprobarRecorte, DIRECCION_ILEGIBLE, recortarDireccion } from "./direccionesDeSuscripciones.ts";

describe("recortar la dirección de una suscripción", () => {
  const legibles: [string, string, string][] = [
    ["el puerto del protocolo, que no se escribe", "https://a.example:443/x", "https://a.example"],
    ["http con puerto", "http://a.example:8080/x", "http://a.example:8080"],
    ["una @ en la clave", "https://u:c@ve@a.example/x", "https://a.example"],
    ["una clave sin usuario", "https://:clave@a.example/x", "https://a.example"],
    ["un usuario sin clave", "https://token@a.example/x", "https://a.example"],
    ["una @ codificada en el camino", "https://a.example/u%40x", "https://a.example"],
    ["barras invertidas y sin barras", "https:\\\\u:c@a.example\\x", "https://a.example"],
    ["espacios y saltos de línea", " \thttps://u:c@a.exa\nmple/x\n", "https://a.example"],
    ["IPv4", "https://10.0.0.1:9443/x", "https://10.0.0.1:9443"],
    ["IPv6 sin puerto", "https://u:c@[::1]/x", "https://[::1]"],
    ["un servidor en mayúsculas", "HTTPS://A.EXAMPLE/X", "https://a.example"],
    ["un protocolo que no es de la web", "ftp://u:c@a.example/x", "ftp://a.example"],
  ];
  for (const [caso, guardada, sale] of legibles) {
    it(`REQ-PLA-011: quedan protocolo, servidor y puerto: ${caso}`, () => {
      expect(recortarDireccion(guardada)).toBe(sale);
    });
  }

  const ilegibles: [string, string][] = [
    ["vacía", ""],
    ["un texto cualquiera", "la clave es 1234"],
    ["sin protocolo", "u:c@a.example/x"],
    ["un puerto que no existe", "https://a.example:99999/clave"],
    ["una clave con barra, que parece un puerto", "https://usuario:12/ave@a.example"],
    ["un token con barra", "https://tok/en@a.example"],
    ["una clave con signo de pregunta", "https://usuario:12?ave@a.example"],
    ["una clave con numeral", "https://usuario:12#ave@a.example"],
    ["sin servidor", "data:text/plain,clave"],
    ["una adentro de otra", "blob:https://u:c@a.example/x"],
    ["un archivo", "file:///etc/clave"],
    ["un sustituto suelto en el protocolo", "ht\ud800tps://a.example"],
  ];
  for (const [caso, guardada] of ilegibles) {
    it(`REQ-PLA-011: sale «[no se puede leer]», sin lanzar: ${caso}`, () => {
      expect(recortarDireccion(guardada)).toBe(DIRECCION_ILEGIBLE);
    });
  }
});

describe("comprobar que el recorte pasó por todas las filas", () => {
  const manifiesto = {
    esquema: "eventos",
    tablas: [
      { tabla: "outbox", filas: 7, columnas: ["id"] },
      { tabla: "suscripciones", filas: 2, columnas: ["id", "url"] },
    ],
  } as unknown as Manifiesto;

  it("REQ-PLA-011: si una fila con dirección no pasó por el recorte, la exportación falla", () => {
    expect(() => comprobarRecorte(manifiesto, 2)).not.toThrow();
    expect(() => comprobarRecorte(manifiesto, 1)).toThrow("no pasaron por el recorte");
    expect(() => comprobarRecorte(manifiesto, 0)).toThrow("no pasaron por el recorte");
  });
});
