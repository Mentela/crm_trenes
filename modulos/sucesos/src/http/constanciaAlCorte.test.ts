// La constancia cargada después de un corte no cambia el estado de situación a ese corte (T1-172; REQ-SUC-006 y
// REQ-SUC-034; contrato 24.3.1): el reloj del hecho relevante que una evidencia asociada después mueve a la hora del
// envío sigue «cumplido tarde» al corte anterior, y «cumplido» al día. Contra PostgreSQL y MinIO reales (ADR 0006),
// con la hora real, como `estadoDeSituacionAlCorte.test.ts`: el corte cae entre dos cargas de verdad.
import { randomBytes } from "node:crypto";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => new Date() },
    conAlmacen: true,
    concesion: { tomaDePosesion: new Date("2020-01-01T00:00:00-03:00"), finDeConcesion: "2070-12-31" },
    red: crearRedEnMemoria([tramo("c3", 0, 600, { vigenteDesde: "2020-01-01" })]),
  });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const HORA_MS = 3_600_000;
const haceHoras = (horas: number) => new Date(Date.now() - horas * HORA_MS).toISOString();
const pasaUnMomento = () => new Promise((listo) => setTimeout(listo, 20));

async function ok(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown, estado = 200) {
  const r = await pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Un suceso con un herido leve (hecho relevante) conocido hace casi 30 h: su reloj de 24 h ya venció. */
const suceso = () => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: haceHoras(30),
  horaConocimiento: haceHoras(29.9),
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
});

const acuse = async (usuario: Usuario, sucesoId: string) => {
  const contenido = Buffer.concat([new TextEncoder().encode("%PDF-1.7\n"), randomBytes(64)]);
  const cargada = await ok(
    usuario,
    "POST",
    `/sucesos/${sucesoId}/evidencias`,
    {
      archivo: { tipo: "application/pdf", contenido: contenido.toString("base64") },
      capturadaEn: haceHoras(27),
      nombreDeArchivo: "acuse.pdf",
    },
    201,
  );
  return cargada.id as string;
};

type Reloj = { clave: string; estado: string; cumplidoEn: string | null };

const hechoRelevanteAl = async (usuario: Usuario, numero: string, corte: string) => {
  const datos = await ok(
    usuario,
    "GET",
    `/sucesos/estado-de-situacion?linea=belgrano&corte=${encodeURIComponent(corte)}`,
  );
  return (datos.sucesos as { numero: string; relojes: Reloj[] }[])
    .find((s) => s.numero === numero)
    ?.relojes.find((r) => r.clave === "hecho_relevante");
};

describe("constancia cargada después de un corte", () => {
  // Revisión de la PR #384 (decisión delegada): reemplaza a «la evidencia asociada después mueve el cumplimiento sin
  // cambiar el estado de situación a un corte anterior». Ahora el reloj queda a validar, y al corte anterior no.
  it("REQ-SUC-006: la evidencia asociada después deja el reloj a validar sin cambiar el estado de situación a un corte anterior", async () => {
    const usuario = concesionarioDe("emp-cdc-corte");
    const { id, numero } = await ok(usuario, "POST", "/sucesos", suceso(), 201);
    const { comunicaciones } = await ok(usuario, "GET", `/sucesos/${id}/comunicaciones`);
    const huella = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante").huella;
    // Salió en plazo, hace 28 h, pero se registra recién ahora y sin constancia: cumple a la hora del registro.
    const enviadaEn = haceHoras(28);
    const enviada = await ok(
      usuario,
      "POST",
      `/sucesos/${id}/comunicaciones`,
      {
        tipo: "hecho_relevante",
        huella,
        canal: "correo_electronico",
        enviadaEn,
        envios: [
          { destino: "concedente", destinatario: "mesa@concedente.gob.ar" },
          { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
        ],
      },
      201,
    );
    expect(enviada.enPlazo).toBe(false);
    const registrado = enviada.cumplidoEn as string;

    await pasaUnMomento();
    const corte = new Date().toISOString();
    await pasaUnMomento();
    const alCorte = await hechoRelevanteAl(usuario, numero, corte);
    expect(alCorte).toMatchObject({ estado: "cumplido_tarde", cumplidoEn: registrado });

    for (const envio of enviada.envios as { id: string }[]) {
      await ok(
        usuario,
        "POST",
        `/sucesos/comunicaciones/${envio.id}/constancias`,
        {
          evidenciaId: await acuse(usuario, id),
        },
        201,
      );
    }

    // Al mismo corte, lo mismo; al día, a validar con la hora declarada del envío.
    expect(await hechoRelevanteAl(usuario, numero, corte)).toEqual(alCorte);
    await pasaUnMomento();
    expect(await hechoRelevanteAl(usuario, numero, new Date().toISOString())).toMatchObject({
      estado: "a_validar",
      cumplidoEn: null,
      aValidarEn: new Date(enviadaEn).toISOString(),
    });
  });
});
