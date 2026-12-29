// T1-168 contra PostgreSQL real (ADR 0006), con `fastify.inject`: el inventario inicial sale del informe conjunto
// cerrado con la versión del maestro que regía al cierre (REQ-BIE-006; contrato 5.4.2 y 6.1), un bien que faltaba al
// inicio tiene escudo solo mientras siga faltando y la fecha del reclamo se guarda y compara como fecha argentina
// (REQ-BIE-007; contrato 9.6.7). T1-175 (ADR 0017, A + D): el escudo pide el acta de constatación de la AC adjunta y
// confirmada por otra persona, así que el entorno lleva el almacén real de `@crm/archivos/pruebas`.
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

let entorno: Entorno;
let almacen: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

beforeAll(async () => {
  almacen = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { almacen: almacen.almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await almacen?.detener();
});

const DIA = 24 * 60 * 60 * 1000;
const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const INFORMES = "/bienes/informes-conjuntos";
const RECLAMOS = "/bienes/reclamos";

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function cambiarBien(id: string, cambios: Record<string, unknown>) {
  const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${id}`, cambios);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

const reclamo = (bienId: string, cambios: Record<string, unknown>) =>
  crear(RECLAMOS, {
    bienId,
    referencia: "Nota CNRT GI 12/2027",
    descripcion: "Estado del bien",
    ...cambios,
  });

type BienCongelado = { bienId: string; version: number; km: number | null; estado: string | null; existencia: string };

describe("inventario inicial de Belgrano tomado del informe conjunto cerrado", () => {
  let estacion: string;
  let caseta: string;
  let informe: { id: string; cerradoEn: string };
  let inventario: { id: string; huella: string; contenido: { sal?: string; bienes: BienCongelado[] } };

  beforeAll(async () => {
    estacion = (
      await crear(INVENTARIO, {
        clase: "transferido",
        linea: "belgrano",
        tipo: "estacion",
        descripcion: "Estación del km 20",
        ramal: "c3",
        km: 20,
        estado: "regular",
      })
    ).id;
    // Una caseta que el relevamiento conjunto no encontró: faltante al inicio, sin estado en el maestro.
    caseta = (
      await crear(INVENTARIO, {
        clase: "transferido",
        linea: "belgrano",
        tipo: "instalacion",
        descripcion: "Caseta de señales",
        ramal: "c14",
        km: 120,
      })
    ).id;
    await crear(RELEVAMIENTOS, {
      bienId: estacion,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    await crear(RELEVAMIENTOS, {
      bienId: caseta,
      existencia: "faltante",
      fecha: "2027-03-05",
      responsable: "Ana Pérez",
    });
    informe = await crear(
      INFORMES,
      { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
      USUARIOS.reservado,
    );
  });

  it("REQ-BIE-006: cada bien se congela con la versión del maestro (número, km y estado) que regía al cierre del informe, no la vigente al congelar, y la huella es la del contenido al cierre", async () => {
    entorno.reloj.avanzar(DIA); // 2027-03-11: el maestro cambia después del cierre y antes de congelar.
    expect(await cambiarBien(estacion, { version: 1, estado: "malo", km: 25 })).toMatchObject({
      version: 2,
      estado: "malo",
      km: 25,
    });

    inventario = await congelarPorHttp(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
    });
    // T1-478: lo pidió una persona y lo congeló otra.
    expect(inventario).toMatchObject({
      pedidoPor: "usuario:u-concesionario",
      congeladoPor: "usuario:u-concesionario-confirma",
    });
    const congelada = inventario.contenido.bienes.find((b) => b.bienId === estacion);
    expect(congelada).toMatchObject({ version: 1, km: 20, estado: "regular", existencia: "verificada" });
    expect(inventario.contenido.bienes.find((b) => b.bienId === caseta)).toMatchObject({
      version: 1,
      km: 120,
      estado: null,
      existencia: "faltante",
    });

    // Lo relevado es lo del informe cerrado; la huella, la del contenido al cierre.
    const cerrado = await pedir(USUARIOS.cnrt, "GET", `${INFORMES}/${informe.id}`);
    expect(cerrado.statusCode, cerrado.body).toBe(200);
    const delInforme = cerrado.json().contenido.bienes as Record<string, unknown>[];
    expect(inventario.contenido.bienes.map(({ version: _v, km: _k, estado: _e, ...resto }) => resto)).toEqual(
      delInforme,
    );
    expect(inventario.huella).toBe(huellaDeContenido(inventario.contenido));
    // T1-564: más el valor al azar del pedido, que solo se conoce leyendo el contenido.
    expect(inventario.contenido.sal).toMatch(/^[0-9a-f]{64}$/);
    expect(inventario.huella).toBe(
      huellaDeContenido({
        empresaId: "concesionaria",
        linea: "belgrano",
        informeConjuntoId: informe.id,
        fechaDelActa: "2027-03-10",
        referenciaDelActa: "Acta de TdP Belgrano N.º 1",
        sal: inventario.contenido.sal,
        bienes: delInforme.map((b) =>
          b.bienId === estacion
            ? { ...b, version: 1, km: 20, estado: "regular" }
            : { ...b, version: 1, km: 120, estado: null },
        ),
      }),
    );

    // La línea de base del bien es la del cierre: el «malo» de la versión 2 es deterioro respecto del inicio.
    const base = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${estacion}/linea-de-base?fecha=2027-03-11`);
    expect(base.json()).toMatchObject({
      inicial: { existencia: "verificada", estado: "regular", version: 1 },
      actual: { estado: "malo", version: 2 },
      deterioro: true,
    });
  });

  it("REQ-BIE-007: un bien faltante al inicio que sigue faltando conserva la condición relevada (cita del 9.6.7); si aparece con un estado cargado o constatado por la AC, el reclamo queda sin línea de base", async () => {
    // 2027-03-11: la caseta sigue faltando (sin estado): pendiente de constatación con la cita, no sancionable por su estado.
    const sigueFaltando = await reclamo(caseta, { fecha: "2027-03-11" });
    expect(sigueFaltando.evaluacion).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: expect.stringContaining("9.6.7"),
      inicial: { existencia: "faltante", estado: null },
      estadoAlReclamo: null,
    });

    // Aparece constatada por la AC el mismo día: no hay estado inicial con qué compararla.
    expect((await reclamo(caseta, { fecha: "2027-03-11", estadoConstatado: "bueno" })).evaluacion).toMatchObject({
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
    });

    // 2027-03-12: el concesionario le carga un estado en el maestro.
    entorno.reloj.avanzar(DIA);
    await cambiarBien(caseta, { version: 1, estado: "bueno" });
    expect((await reclamo(caseta, { fecha: "2027-03-12" })).evaluacion).toMatchObject({
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      estadoAlReclamo: "bueno",
    });
    // El reclamo del día en que todavía faltaba no cambia.
    const leido = await pedir(USUARIOS.cnrt, "GET", `${RECLAMOS}/${sigueFaltando.id}`);
    expect(leido.json().evaluacion).toMatchObject({ calificacion: "pendiente_de_constatacion" });
  });

  it("REQ-BIE-007: la fecha del reclamo con hora se guarda y se compara como fecha argentina: la madrugada UTC del día del acta es el día anterior, fuera de la línea de base", async () => {
    // 2027-03-10T02:00Z es el 9 de marzo a las 23 en la Argentina: antes del acta del 10.
    const anterior = await reclamo(estacion, { fecha: "2027-03-10T02:00:00Z", estadoConstatado: "regular" });
    expect(anterior).toMatchObject({
      fecha: "2027-03-09",
      evaluacion: { calificacion: "fuera_de_la_linea_de_base", noSancionable: false },
    });
    // 2027-03-11T02:00Z es el 10 a las 23 en la Argentina: el día del acta, adentro, con la versión de ese día.
    // T1-175: el escudo, con el acta de constatación de la AC adjunta y confirmada por otra persona.
    const alta = await reclamo(estacion, { fecha: "2027-03-11T02:00:00Z", estadoConstatado: "regular" });
    expect(alta.evaluacion).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
    const adjunta = await pedir(USUARIOS.concesionario, "POST", `${RECLAMOS}/${alta.id}/constatacion`, {
      estadoConstatado: "regular",
      constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
      fechaDeConstatacion: "2027-03-10",
      archivo: {
        tipo: "application/pdf",
        contenido: Buffer.from("%PDF-1.7\nActa de constatación CNRT 1/2027\n%%EOF\n").toString("base64"),
      },
    });
    expect(adjunta.statusCode, adjunta.body).toBe(201);
    const confirmada = await pedir(USUARIOS.colega, "POST", `${RECLAMOS}/${alta.id}/constatacion/confirmacion`);
    expect(confirmada.statusCode, confirmada.body).toBe(201);
    const delActa = confirmada.json();
    expect(delActa).toMatchObject({
      fecha: "2027-03-10",
      evaluacion: { calificacion: "no_sancionable", noSancionable: true, estadoAlReclamo: "regular" },
    });
    // Sin zona, la hora es argentina.
    expect(await reclamo(estacion, { fecha: "2027-03-10T23:30:00", estadoConstatado: "regular" })).toMatchObject({
      fecha: "2027-03-10",
    });
    // Una fecha con hora que en la Argentina todavía es futura, o en otro formato, es 422.
    const futura = await pedir(USUARIOS.concesionario, "POST", RECLAMOS, {
      bienId: estacion,
      fecha: "2027-03-13T03:00:00Z",
      referencia: "Nota",
      descripcion: "Estado",
    });
    expect(futura.statusCode).toBe(422);
    expect(futura.json()).toMatchObject({ codigo: "reclamo-invalido", errores: [{ campo: "fecha" }] });
    const otroFormato = await pedir(USUARIOS.concesionario, "POST", RECLAMOS, {
      bienId: estacion,
      fecha: "10/03/2027",
      referencia: "Nota",
      descripcion: "Estado",
    });
    expect(otroFormato.statusCode).toBe(422);

    // En una edición, la misma fecha argentina escrita con hora no es un cambio; otro día sí (dato de la AC).
    const mismaFecha = await pedir(USUARIOS.concesionario, "PATCH", `${RECLAMOS}/${anterior.id}`, {
      version: 1,
      fecha: "2027-03-09T23:00:00-03:00",
      descripcion: "Estado del bien, ampliado",
    });
    expect(mismaFecha.statusCode, mismaFecha.body).toBe(200);
    expect(mismaFecha.json()).toMatchObject({ fecha: "2027-03-09", version: 2 });
    const otroDia = await pedir(USUARIOS.concesionario, "PATCH", `${RECLAMOS}/${anterior.id}`, {
      version: 2,
      fecha: "2027-03-10T12:00:00-03:00",
    });
    expect(otroDia.statusCode).toBe(422);
    expect(otroDia.json()).toMatchObject({ codigo: "reclamo-inmutable", errores: [{ campo: "fecha" }] });
  });
});
