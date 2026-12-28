import { describe, expect, it } from "vitest";
import { soloElCamino } from "./index.ts";

describe("soloElCamino", () => {
  it.each([
    ["/exportacion", "/exportacion"],
    ["/", "/"],
    ["*", "*"],
    ["/testigos/a%3Fb%23c", "/testigos/a%3Fb%23c"],
    ["/enlaces/http://x/y", "/enlaces/http://x/y"],
    ["//crm.ejemplo/exportacion", "//crm.ejemplo/exportacion"],
  ])("REQ-PLA-003: un camino queda como vino: %s", (direccion, camino) => {
    expect(soloElCamino(direccion)).toBe(camino);
  });

  it.each([
    ["http://crm.ejemplo", "/"],
    ["http://crm.ejemplo?nombre=Ana/exportacion", "/"],
    ["http://crm.ejemplo#nombre=Ana/exportacion", "/"],
    ["http://crm.ejemplo/exportacion#nombre=Ana", "/exportacion"],
    ["http://[mal/exportacion?nombre=Ana", "/exportacion"],
    ["http:///exportacion", "/exportacion"],
    ["ftp://crm.ejemplo/exportacion?nombre=Ana", "/exportacion"],
    ["?nombre=Ana", "/"],
    ["", "/"],
  ])("REQ-PLA-003: una dirección rara o ilegible no lanza ni deja la consulta: %s", (direccion, camino) => {
    expect(soloElCamino(direccion)).toBe(camino);
  });

  it.each([
    ["http://usuario:clave@servidor/camino?x=1", "/camino"],
    ["http://usuario:clave@servidor:4100/camino#x=1", "/camino"],
    ["HTTPS://usuario@servidor/camino", "/camino"],
    ["http://usuario:clave@servidor", "/"],
  ])("REQ-PLA-003: el usuario, la clave y el servidor no quedan: %s", (direccion, camino) => {
    expect(soloElCamino(direccion)).toBe(camino);
  });

  // Sin esquema: `//usuario:clave@servidor/camino` (RFC 3986, 4.2).
  it.each([
    ["//usuario:clave@servidor/camino?x=1", "/camino"],
    ["//usuario:clave@servidor:4100/camino#x=1", "/camino"],
    ["//usuario@servidor/camino", "/camino"],
    ["//usuario:cl@ve@servidor/camino", "/camino"],
    ["//usuario:clave@servidor/camino/a@b", "/camino/a@b"],
    ["//usuario:clave@servidor", "/"],
    ["//usuario:clave@servidor?x=1", "/"],
    ["//usuario:clave@servidor#x=1", "/"],
  ])("REQ-PLA-003: sin esquema tampoco quedan el usuario, la clave ni el servidor: %s", (direccion, camino) => {
    expect(soloElCamino(direccion)).toBe(camino);
  });

  it.each([
    ["//crm.ejemplo/exportacion?correo=ana@ejemplo", "//crm.ejemplo/exportacion"],
    ["//crm.ejemplo/a@b", "//crm.ejemplo/a@b"],
    ["//crm.ejemplo?correo=ana@ejemplo/x", "//crm.ejemplo"],
    ["//crm.ejemplo#ana@ejemplo/x", "//crm.ejemplo"],
    ["/enlaces//ana@ejemplo/x", "/enlaces//ana@ejemplo/x"],
    ["/ana@ejemplo/x", "/ana@ejemplo/x"],
  ])("REQ-PLA-003: una «@» que no está en el servidor no cambia el camino: %s", (direccion, camino) => {
    expect(soloElCamino(direccion)).toBe(camino);
  });

  // Con una expresión que retrocede, el tiempo crece con el cuadrado del largo y esto tardaría minutos.
  it.each([
    ["sin «@»", `//${"a".repeat(1_000_000)}`, `//${"a".repeat(1_000_000)}`],
    ["toda de «@»", `//${"@".repeat(1_000_000)}/camino`, "/camino"],
    ["toda de barras", "/".repeat(1_000_000), "/".repeat(1_000_000)],
  ])("REQ-PLA-003: una dirección de un millón de caracteres no demora: %s", (_caso, direccion, camino) => {
    const inicio = performance.now();
    const resultado = soloElCamino(direccion);
    expect(performance.now() - inicio).toBeLessThan(1_000);
    expect(resultado === camino).toBe(true);
  });
});
