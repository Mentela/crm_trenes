// Contactos de emergencia y recursos de auxilio por ramal y km (T1-27; REQ-SUC-023) contra PostgreSQL real (ADR 0006)
// con `fastify.inject`. La jurisdicción del km la responde la red en memoria (ADR 0009 §2). Cada escenario usa su propia
// empresa.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  RED_DEL_ESCENARIO,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  const red = crearRedEnMemoria(RED_DEL_ESCENARIO, [
    {
      ramal: "c3",
      kmDesde: 150,
      kmHasta: 250,
      provincia: { codigo: "AR-B", nombre: "Buenos Aires" },
      departamento: "Pergamino",
      municipio: null,
    },
    { ramal: "c3", kmDesde: 250, kmHasta: 600, provincia: { codigo: "AR-S", nombre: "Santa Fe" } },
  ]);
  entorno = await prepararEntorno({ reloj: relojFijo("2027-07-06T12:00:00-03:00"), red });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function alta(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", url, { linea: "belgrano", ramal: "c3", ...cuerpo });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const contacto = (u: Usuario, cuerpo: Record<string, unknown>) =>
  alta(u, "/sucesos/contactos-de-emergencia", { telefono: "0800-111", ...cuerpo });
const recurso = (u: Usuario, cuerpo: Record<string, unknown>) =>
  alta(u, "/sucesos/recursos-de-auxilio", {
    tipo: "grua",
    descripcion: "Grúa de 60 t",
    estado: "disponible",
    ...cuerpo,
  });

const ids = (lista: { id: string }[]) => lista.map((x) => x.id);

describe("contactos y recursos por ubicación", () => {
  it("REQ-SUC-023: dado un ramal y un km da los contactos de su jurisdicción, el centro de control, la guardia legal y los recursos con base y estado", async () => {
    const u = concesionarioDe("emp-eme-ubi");
    const comisaria = await contacto(u, {
      tipo: "policia",
      nombre: "Comisaría Pergamino",
      provincia: "AR-B",
      departamento: "Pergamino",
    });
    const bomberos = await contacto(u, { tipo: "bomberos", nombre: "Bomberos de la provincia", provincia: "AR-B" });
    await contacto(u, { tipo: "policia", nombre: "Policía de Santa Fe", provincia: "AR-S" });
    const inactivo = await contacto(u, { tipo: "policia", nombre: "Destacamento cerrado", provincia: "AR-B" });
    const control = await contacto(u, { tipo: "centro_de_control", nombre: "Centro de control Belgrano" });
    const guardia = await contacto(u, {
      tipo: "guardia_legal",
      nombre: "Guardia Pasiva Legal 24 h",
      canalAlternativo: "guardia@example.com",
    });
    const baja = await pedir(u, "PATCH", `/sucesos/contactos-de-emergencia/${inactivo.id}`, {
      version: 1,
      activo: false,
    });
    expect(baja.statusCode, baja.body).toBe(200);
    expect(baja.json()).toMatchObject({ activo: false, version: 2 });

    const grua = await recurso(u, { base: "Pergamino", baseKm: 228 });
    const rescate = await recurso(u, {
      tipo: "equipo_de_rescate",
      descripcion: "Equipo de rescate",
      base: "Junín",
      baseKm: 200,
    });
    const rota = await recurso(u, {
      descripcion: "Grúa de 30 t",
      base: "Rojas",
      baseKm: 211,
      estado: "fuera_de_servicio",
    });

    const r = await pedir(u, "GET", "/sucesos/emergencias?linea=belgrano&ramal=c3&km=210.5&fecha=2027-07-06");
    expect(r.statusCode, r.body).toBe(200);
    const e = r.json();
    expect(e).toMatchObject({
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      fecha: "2027-07-06",
      jurisdiccion: { provincia: "AR-B", departamento: "Pergamino", municipio: null },
    });
    expect(ids(e.contactos.emergencias)).toEqual([comisaria.id, bomberos.id]);
    expect(ids(e.contactos.centroDeControl)).toEqual([control.id]);
    expect(e.contactos.guardiaLegal).toEqual([guardia]);
    expect(e.recursos.disponibles.map((x: { id: string; distanciaKm: number }) => [x.id, x.distanciaKm])).toEqual([
      [rescate.id, 10.5],
      [grua.id, 17.5],
    ]);
    expect(e.recursos.disponibles[0]).toMatchObject({ base: "Junín", baseKm: 200, estado: "disponible" });
    // Fuera de servicio: no se ofrece como disponible, pero se ve con su estado.
    expect(e.recursos.noDisponibles).toEqual([{ ...rota, distanciaKm: 0.5 }]);

    // Al ponerla fuera de servicio, la grúa deja de ofrecerse.
    const fuera = await pedir(u, "PATCH", `/sucesos/recursos-de-auxilio/${grua.id}`, {
      version: 1,
      estado: "fuera_de_servicio",
    });
    expect(fuera.statusCode, fuera.body).toBe(200);
    const [evento] = await entorno.eventos("sucesos.recurso-de-auxilio-actualizado", "recursoId", grua.id);
    expect(evento).toMatchObject({ estado: "fuera_de_servicio", cambios: ["estado"], version: 2 });
    const despues = (await pedir(u, "GET", "/sucesos/emergencias?linea=belgrano&ramal=c3&km=210.5")).json();
    expect(ids(despues.recursos.disponibles)).toEqual([rescate.id]);
    expect(ids(despues.recursos.noDisponibles)).toEqual([rota.id, grua.id]);

    // En otra jurisdicción del ramal cambian los de emergencias, no los del ramal.
    const santaFe = (await pedir(u, "GET", "/sucesos/emergencias?linea=belgrano&ramal=c3&km=400")).json();
    expect(santaFe.contactos.emergencias.map((c: { nombre: string }) => c.nombre)).toEqual(["Policía de Santa Fe"]);
    expect(ids(santaFe.contactos.guardiaLegal)).toEqual([guardia.id]);
  });

  it("REQ-SUC-023: valida el alta: jurisdicción según el tipo y recursos con base, km y estado conocidos", async () => {
    const u = concesionarioDe("emp-eme-val");
    const sinProvincia = await pedir(u, "POST", "/sucesos/contactos-de-emergencia", {
      linea: "belgrano",
      ramal: "c3",
      tipo: "bomberos",
      nombre: "Bomberos",
      telefono: "100",
    });
    expect(sinProvincia.statusCode, sinProvincia.body).toBe(422);
    const sinBase = await pedir(u, "POST", "/sucesos/recursos-de-auxilio", {
      linea: "belgrano",
      ramal: "c3",
      tipo: "grua",
      descripcion: "Grúa",
      base: " ",
      baseKm: 10,
      estado: "disponible",
    });
    expect(sinBase.statusCode, sinBase.body).toBe(422);
    const r = await recurso(u, { base: "Retiro", baseKm: 0 });
    const vieja = await pedir(u, "PATCH", `/sucesos/recursos-de-auxilio/${r.id}`, { version: 9, estado: "en_uso" });
    expect(vieja.statusCode, vieja.body).toBe(409);
  });

  it("REQ-SUC-023: los contactos y recursos se filtran por la empresa, la línea y el ramal del alcance", async () => {
    const u = concesionarioDe("emp-eme-alc");
    const c = await contacto(u, { tipo: "guardia_legal", nombre: "Guardia" });
    const r = await recurso(u, { base: "Pergamino", baseKm: 228 });

    const otra = concesionarioDe("emp-eme-otra");
    const deOtra = (await pedir(otra, "GET", "/sucesos/emergencias?linea=belgrano&ramal=c3&km=210")).json();
    expect(deOtra.contactos.guardiaLegal).toEqual([]);
    expect(deOtra.recursos.disponibles).toEqual([]);
    expect(ids((await pedir(otra, "GET", "/sucesos/contactos-de-emergencia")).json().contactos)).not.toContain(c.id);
    expect(ids((await pedir(otra, "GET", "/sucesos/recursos-de-auxilio")).json().recursos)).not.toContain(r.id);
    expect(
      (await pedir(otra, "PATCH", `/sucesos/recursos-de-auxilio/${r.id}`, { version: 1, estado: "en_uso" })).statusCode,
    ).toBe(404);
    expect(
      (await pedir(otra, "PATCH", `/sucesos/contactos-de-emergencia/${c.id}`, { version: 1, activo: false }))
        .statusCode,
    ).toBe(404);

    const otroRamal = subcontratistaDe("emp-eme-alc", ["c14"]);
    expect((await pedir(otroRamal, "GET", "/sucesos/emergencias?linea=belgrano&ramal=c3&km=210")).statusCode).toBe(404);
    expect(ids((await pedir(otroRamal, "GET", "/sucesos/contactos-de-emergencia")).json().contactos)).toEqual([]);
    expect(ids((await pedir(otroRamal, "GET", "/sucesos/recursos-de-auxilio")).json().recursos)).toEqual([]);
    expect(
      (await pedir(otroRamal, "PATCH", `/sucesos/recursos-de-auxilio/${r.id}`, { version: 1, estado: "en_uso" }))
        .statusCode,
    ).toBe(404);
    const altaAjena = await pedir(otroRamal, "POST", "/sucesos/recursos-de-auxilio", {
      linea: "belgrano",
      ramal: "c3",
      tipo: "grua",
      descripcion: "Grúa",
      base: "Junín",
      baseKm: 200,
      estado: "disponible",
    });
    expect(altaAjena.statusCode, altaAjena.body).toBe(404);

    const delRamal = subcontratistaDe("emp-eme-alc", ["c3"]);
    expect(ids((await pedir(delRamal, "GET", "/sucesos/recursos-de-auxilio")).json().recursos)).toEqual([r.id]);
  });
});
