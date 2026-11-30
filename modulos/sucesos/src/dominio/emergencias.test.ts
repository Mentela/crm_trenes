import { describe, expect, it } from "vitest";
import {
  type ContactoDeEmergencia,
  contactosParaLaUbicacion,
  recursosParaElKm,
  validarJurisdiccionDelContacto,
} from "./emergencias.ts";

const contacto = (id: string, extra: Partial<ContactoDeEmergencia>): ContactoDeEmergencia => ({
  id,
  tipo: "policia",
  activo: true,
  provincia: "AR-B",
  departamento: null,
  municipio: null,
  ...extra,
});

const KM = { provincia: "AR-B", departamento: "Pergamino", municipio: "Pergamino" };

describe("contactos para la ubicación", () => {
  it("REQ-SUC-023: da los de emergencias de la jurisdicción del km, del más específico al más general, y los del ramal", () => {
    const contactos = [
      contacto("c1", { tipo: "bomberos" }),
      contacto("c2", { departamento: "Pergamino", municipio: "Pergamino" }),
      contacto("c3", { departamento: "Rojas" }),
      contacto("c4", { provincia: "AR-S" }),
      contacto("c5", { departamento: "pergamino" }),
      contacto("c6", { tipo: "guardia_legal", provincia: null }),
      contacto("c7", { tipo: "centro_de_control", provincia: null }),
      contacto("c8", { activo: false }),
    ];
    const r = contactosParaLaUbicacion(contactos, KM);
    expect(r.emergencias.map((c) => c.id)).toEqual(["c2", "c5", "c1"]);
    expect(r.guardiaLegal.map((c) => c.id)).toEqual(["c6"]);
    expect(r.centroDeControl.map((c) => c.id)).toEqual(["c7"]);
  });

  it("REQ-SUC-023: sin jurisdicción cargada no ofrece emergencias, pero sí el centro de control y la guardia legal", () => {
    const r = contactosParaLaUbicacion(
      [contacto("c1", {}), contacto("c2", { tipo: "centro_de_control", provincia: null })],
      null,
    );
    expect(r.emergencias).toEqual([]);
    expect(r.centroDeControl.map((c) => c.id)).toEqual(["c2"]);
  });

  it("REQ-SUC-023: un contacto de emergencias lleva provincia; el centro de control y la guardia legal, ninguna", () => {
    expect(() =>
      validarJurisdiccionDelContacto("policia", { provincia: null, departamento: null, municipio: null }),
    ).toThrow(/jurisdicción/);
    expect(() =>
      validarJurisdiccionDelContacto("policia", { provincia: "AR-B", departamento: null, municipio: "Pergamino" }),
    ).toThrow(/jurisdicción/);
    expect(() =>
      validarJurisdiccionDelContacto("guardia_legal", { provincia: "AR-B", departamento: null, municipio: null }),
    ).toThrow(/jurisdicción/);
    expect(() =>
      validarJurisdiccionDelContacto("bomberos", { provincia: "AR-B", departamento: "Rojas", municipio: null }),
    ).not.toThrow();
  });
});

describe("recursos para el km", () => {
  it("REQ-SUC-023: un recurso fuera de servicio o en uso no se ofrece como disponible; van del más cercano al más lejano", () => {
    const r = recursosParaElKm(
      [
        { id: "r1", estado: "disponible", baseKm: 300 },
        { id: "r2", estado: "fuera_de_servicio", baseKm: 211 },
        { id: "r3", estado: "disponible", baseKm: 200 },
        { id: "r4", estado: "en_uso", baseKm: 215 },
      ],
      210.5,
    );
    expect(r.disponibles.map((x) => [x.id, x.distanciaKm])).toEqual([
      ["r3", 10.5],
      ["r1", 89.5],
    ]);
    expect(r.noDisponibles.map((x) => [x.id, x.estado])).toEqual([
      ["r2", "fuera_de_servicio"],
      ["r4", "en_uso"],
    ]);
  });
});
