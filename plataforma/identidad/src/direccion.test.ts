import { describe, expect, it } from "vitest";
import { soloElCamino } from "./direccion.ts";

// Lo que llega por la red se prueba en plugin.test.ts. Acá, además, lo que Node o el enrutador rechazan antes.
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
});
