// Presentaciones a la AC después de la TdP (T1-95), contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con
// `fastify.inject`, y los relojes de la TdP corridos como los corre el worker. Anexo IV 5.5: la línea de base y el SGAS
// se presentan en la etapa de transición (5.000 UP por infracción y 1.000 UP por día sin subsanar); presentarlos tarde
// subsana, pero no borra el incumplimiento. Cada escenario usa su propia empresa.
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, RELOJ_DE_LA_TDP, RELOJ_DEL_SGAS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de la TdP, que es el 1 de marzo de 2027. */
const HOY = "2027-03-05T12:00:00-03:00";
/** Una presentación después de la TdP y antes de hoy. */
const TARDE = "2027-03-03T10:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const PUNTOS = "/ambiente/linea-de-base/puntos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const SGAS = "/ambiente/sgas/versiones";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const registrarSgas = (usuario: Usuario) =>
  crear(usuario, SGAS, {
    vigenteDesde: "2027-01-15",
    responsable: "Ing. Ana Pérez",
    normasDeReferencia: ["Ley 25.675", "IFC ND1"],
    documento: {
      tipo: "application/pdf",
      contenido: enBase64(new TextEncoder().encode(`%PDF-1.4\n% sgas ${++semilla}\n%%EOF\n`)),
    },
  });

async function congelarLineaDeBase(usuario: Usuario) {
  await crear(usuario, PUNTOS, {
    linea: "belgrano",
    ramal: "c3",
    km: 5.25,
    descripcion: "Alcantarilla con residuos acumulados",
    relevadoEl: "2027-01-10",
    fotos: [
      {
        tipo: "image/jpeg",
        contenido: enBase64(
          jpegConExif({
            fechaHora: "2027:01:10 10:30:00",
            desfase: "-03:00",
            posicion: { lat: -26.75, lon: -65.2 },
            relleno: ++semilla,
          }),
        ),
      },
    ],
  });
  return crear(usuario, VERSIONES, { linea: "belgrano" });
}

const presentacion = (cambios: Record<string, unknown> = {}) => ({
  presentadaEn: TARDE,
  medio: "expediente_electronico",
  referencia: "EX-2027-00099999-APN-CNRT",
  version: 1,
  ...cambios,
});

async function eventos(tipo: string, clave: string, valor: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${valor} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function correrTarea(nombre: string, ahora: string) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, avisoDiasAntes: 15, reloj: relojFijo(ahora) }).find(
    (t) => t.nombre === nombre,
  );
  if (!tarea) throw new Error(`falta la tarea ${nombre}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

describe("SGAS presentado después de la TdP", () => {
  it("REQ-AMB-004: la presentación queda fuera de plazo y el reloj igual avisa «vencido» (anexo IV 5.5)", async () => {
    const usuario = concesionarioDe("sgas-tarde-sa");
    const version = await registrarSgas(usuario);

    const respuesta = await pedir(usuario, "POST", `${SGAS}/${version.id}/presentacion`, presentacion());
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      presentadaEn: "2027-03-03T13:00:00.000Z",
      presentacion: { presentadaEn: "2027-03-03T13:00:00.000Z", aTiempo: false },
    });
    const [presentado] = await eventos("ambiente.sgas-presentado-a-la-ac", "versionId", version.id);
    expect(presentado).toMatchObject({ aTiempo: false });

    // El reloj corre recién después de la presentación tardía: no la toma por cumplida a tiempo.
    await correrTarea(RELOJ_DEL_SGAS, HOY);
    await correrTarea(RELOJ_DEL_SGAS, HOY);
    const avisos = await eventos("ambiente.reloj-del-sgas-avisado", "empresaId", "sgas-tarde-sa");
    expect(avisos).toEqual([
      { empresaId: "sgas-tarde-sa", estado: "vencido", vence: CONCESION.tomaDePosesion.toISOString() },
    ]);
  });

  it("REQ-AMB-004: una presentación con fecha futura se rechaza y no cumple el reloj", async () => {
    const usuario = concesionarioDe("sgas-futuro-sa");
    const version = await registrarSgas(usuario);

    const futura = await pedir(
      usuario,
      "POST",
      `${SGAS}/${version.id}/presentacion`,
      presentacion({ presentadaEn: "2027-03-06T10:00:00-03:00" }),
    );
    expect(futura.statusCode).toBe(422);
    expect(futura.json()).toMatchObject({ codigo: "presentacion-invalida" });
    expect(futura.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["presentadaEn"]);
    expect((await pedir(usuario, "GET", `${SGAS}/${version.id}`)).json()).toMatchObject({
      presentadaEn: null,
      presentacion: null,
      version: 1,
    });
    expect(await eventos("ambiente.sgas-presentado-a-la-ac", "versionId", version.id)).toEqual([]);
  });
});

describe("línea de base presentada después de la TdP", () => {
  it("REQ-AMB-003: la presentación queda fuera de plazo y el reloj igual avisa «vencido» (anexo IV 5.5)", async () => {
    const usuario = concesionarioDe("lb-tarde-sa");
    const version = await congelarLineaDeBase(usuario);

    const respuesta = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/presentacion`, presentacion());
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ estado: "presentada", presentacion: { aTiempo: false } });

    await correrTarea(RELOJ_DE_LA_TDP, HOY);
    const avisos = await eventos("ambiente.reloj-de-la-linea-de-base-avisado", "empresaId", "lb-tarde-sa");
    expect(avisos).toEqual([
      {
        empresaId: "lb-tarde-sa",
        linea: "belgrano",
        estado: "vencido",
        vence: CONCESION.tomaDePosesion.toISOString(),
      },
    ]);
  });
});
