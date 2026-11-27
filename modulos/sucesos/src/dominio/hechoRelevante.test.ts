import { describe, expect, it } from "vitest";
import { SIN_VICTIMAS } from "./catalogos.ts";
import { type EntradaDeHechoRelevante, motivosDeHechoRelevante } from "./hechoRelevante.ts";

const sinMotivos: EntradaDeHechoRelevante = {
  categoria: "incidencia",
  gravedad: "incidente",
  victimas: SIN_VICTIMAS,
  interrumpe: false,
  afectaViaPrincipal: false,
};

describe("motivos de hecho relevante", () => {
  it("REQ-SUC-003: un incidente sin consecuencias no sugiere hecho relevante (caso de la demo)", () => {
    expect(motivosDeHechoRelevante(sinMotivos)).toEqual([]);
  });

  it("REQ-SUC-003: interrumpir la vía principal es motivo de hecho relevante (contrato 24.3.1)", () => {
    expect(
      motivosDeHechoRelevante({
        ...sinMotivos,
        categoria: "colision",
        gravedad: "accidente_leve",
        interrumpe: true,
        afectaViaPrincipal: true,
      }),
    ).toEqual(["Interrupción de la vía principal"]);
    // Una interrupción de una vía secundaria, o sin saber si afecta la principal, no alcanza.
    expect(motivosDeHechoRelevante({ ...sinMotivos, interrumpe: true, afectaViaPrincipal: null })).toEqual([]);
    expect(motivosDeHechoRelevante({ ...sinMotivos, interrumpe: false, afectaViaPrincipal: true })).toEqual([]);
  });

  it("REQ-SUC-003: víctimas, gravedad e incendio o derrame suman sus motivos, en orden", () => {
    expect(
      motivosDeHechoRelevante({
        ...sinMotivos,
        categoria: "incendio_derrame",
        gravedad: "accidente_grave",
        victimas: { fatales: 1, heridosGraves: 1, heridosLeves: 0 },
      }),
    ).toEqual(["Víctimas fatales", "Accidente grave", "Personas heridas", "Incendio o derrame"]);
    expect(motivosDeHechoRelevante({ ...sinMotivos, gravedad: "incidente_grave" })).toEqual([
      "Incidente grave de seguridad",
    ]);
    expect(motivosDeHechoRelevante({ ...sinMotivos, victimas: { ...SIN_VICTIMAS, heridosLeves: 2 } })).toEqual([
      "Personas heridas",
    ]);
  });
});
