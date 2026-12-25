// Sacar un tramo mal incorporado y corregir una fila mal cargada del listado de ramales (T1-497), por la ruta y con
// `crm_app`. Circular 5, C62; contrato 5.4.2 y 9.6.7: antes del Acta de TdP, con motivo y sin borrar nada. HOY es
// 2026-06-15 y todo rige desde el 2026-01-01. Cada caso usa su ramal; los del acta congelan la red y van al final.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pedirDesafectacion } from "../aplicacion/desafectacion.ts";
import { elementosDeLaRedALaFecha, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { situacionesALaFecha } from "../aplicacion/situacion.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const LIMITES = `${CARGA}/limites`;
const BAJAS_DE_LIMITES = `${CARGA}/bajas-de-limites`;
const BAJAS = `${CARGA}/bajas-de-tramos`;
const ENTRAN = `${CARGA}/incorporaciones-de-filas`;
const CORRIGE = `${CARGA}/correcciones-de-filas`;
const LISTADOS = `${CARGA}/listados-de-ramales`;
const motivo = "La lámina decía otra cosa";
const DESDE = "2026-01-01";
const FECHAS = [DESDE, "2026-03-01", HOY];

type Fila = [desde: number, hasta: number, situacion?: string];
const km = (n: number) => n.toFixed(3).replace(".", ",");
/** Un listado de un solo ramal: la página es la del ramal, y cada fila va con sus km. */
const listado = (ramal: string, pagina: number, filas: Fila[]) =>
  importacion(
    "urquiza",
    `${ramal}-p${pagina}.csv`,
    [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...filas.map(
        ([a, b, situacion = "en operación"], i) =>
          `${pagina};${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(Math.abs(b - a))};;;${situacion}`,
      ),
      "",
    ].join("\n"),
  );
const limite = (ramal: string, enKm: number, mas: object = {}) => ({
  ramal,
  km: enKm,
  tipo: "fin-de-concesion",
  fuente: "Circular 5, C62",
  vigenteDesde: DESDE,
  ...mas,
});
const sinRamal = (enKm: number, mas: object = {}) => {
  const { ramal: _, ...resto } = limite("x", enKm, mas);
  return resto;
};
const deLaFila = (pagina: number, fila: number, mas: object = {}) => ({
  linea: "urquiza",
  pagina,
  fila,
  motivo,
  ...mas,
});

/** Un almacén de mentira: acá solo importa que el acta quede registrada. */
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => ({
    ...{ clave, version: "1", huella: huellaSha256(contenido), tamano: contenido.length, retenidoHasta: new Date() },
  }),
} as unknown as Almacen;

let e: Entorno;
beforeAll(async () => {
  e = await crearEntorno({ almacen });
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
});
afterAll(() => e?.cerrar());

const nuevoRamal = (id: string) => e.escribir(`${CARGA}/ramales`, { id, linea: "urquiza", nombre: `Ramal ${id}` });
const importar = (cuerpo: object) => e.escribir(LISTADOS, cuerpo);
const tramosDe = async (ramal: string, fecha = HOY): Promise<{ tramoId: string; kmDesde: number; kmHasta: number }[]> =>
  (await e.leer(`/red/tramos?fecha=${fecha}&ramal=${ramal}`)).tramos;
const kmDe = async (ramal: string, fecha = HOY) => (await tramosDe(ramal, fecha)).map((t) => [t.kmDesde, t.kmHasta]);
/** El tramo del ramal que empieza en ese km. */
const tramoEn = async (ramal: string, desde: number) =>
  (await tramosDe(ramal)).find((t) => t.kmDesde === desde)?.tramoId as string;
const situacionDe = async (ramal: string, tramoId: string) =>
  (await e.leer(`/red/situaciones?fecha=${HOY}&ramal=${ramal}`)).situaciones.find(
    (s: { tramoId: string }) => s.tramoId === tramoId,
  )?.situacion;

/** Rechaza y comprueba que no quedó nada escrito. */
async function rechazar(
  estado: number,
  url: string,
  cuerpo: object,
  codigo: string,
  quien: Parameters<Entorno["rechazar"]>[3] = USUARIOS.concesionario,
) {
  const foto = async () => {
    const { rows } = await sql`
      select (select count(*) from red_ferroviaria.cambios) as cambios,
             (select count(*) from red_ferroviaria.limites) as limites,
             (select jsonb_agg(t order by t.id) from red_ferroviaria.tramos t) as tramos`.execute(e.base.db);
    return { ...(await e.asentados()), ...(rows[0] as object) };
  };
  const antes = await foto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(r.codigo).toBe(codigo);
  expect(await foto()).toEqual(antes);
  return r;
}
const mensajes = (r: { errores: { mensaje: string }[] }) => r.errores.map((x) => x.mensaje);
const campos = (r: { errores: { campo: string }[] }) => r.errores.map((x) => x.campo);

let archivos = 500;
const cargarPaso = async (ramal: string, enKm: number): Promise<string> => {
  archivos += 1;
  await e.escribir(
    `${CARGA}/pasos-a-nivel`,
    importacion(
      "urquiza",
      `pan-${archivos}.csv`,
      [
        "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
        `${archivos};1;${ramal};${km(enKm)};Paso particular de Juan Pérez;Entre Ríos;Vehicular;Particular;;;;`,
        "",
      ].join("\n"),
    ),
  );
  return (await pasosANivelALaFecha(e.base.db, { fecha: HOY, ramal })).find((p) => p.km === enKm)
    ?.pasoANivelId as string;
};
const cargarObra = async (ramal: string, enKm: number) => {
  archivos += 1;
  await e.escribir(
    `${CARGA}/obras-de-arte`,
    importacion(
      "urquiza",
      `oda-${archivos}.csv`,
      [
        "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
        `${archivos};1;${ramal};${km(enKm)};Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;`,
        "",
      ].join("\n"),
    ),
  );
};
const cargarEstacion = async (ramal: string, enKm: number): Promise<string> =>
  (
    await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion(`Parada ${ramal} ${enKm}`, enKm, ramal)],
    })
  ).estaciones[0].estacionId;
const asignar = async (ramal: string, kmDesde: number, kmHasta: number, mas: object = {}): Promise<string> =>
  (
    await e.escribir(`${CARGA}/responsables`, {
      ramal,
      kmDesde,
      kmHasta,
      funcion: "mantenimiento",
      empresa: "vias-del-litoral",
      tipo: "subcontratista",
      acto: "Contrato 4/2026",
      actoFecha: DESDE,
      fundamento: "Subcontratación del ramal",
      autorizacion: { acto: "Resolución del Concedente 9/2025", fecha: "2025-12-01" },
      ...mas,
    })
  ).responsableId;
const cargarSegmento = async (ramal: string, kmDesde: number, kmHasta: number, vigenteDesde = DESDE): Promise<string> =>
  (
    await e.escribir(`${CARGA}/segmentos-de-capa`, {
      ramal,
      capa: "velocidad",
      via: "unica",
      kmDesde,
      kmHasta,
      valor: { kmPorHora: 30 },
      vigenteDesde,
      fundamento: "Inventario inicial",
      motivo,
    })
  ).segmentoId;

describe("sacar un tramo que se incorporó por error", () => {
  it("REQ-RED-007: deja de contar a toda fecha, con motivo, auditoría y evento, y no se borra", async () => {
    await importar(
      listado("a1", 1, [
        [0, 50],
        [50, 90],
      ]),
    );
    const tramoId = await tramoEn("a1", 50);
    await rechazar(422, BAJAS, { tramoId }, "motivo-obligatorio");
    await rechazar(422, BAJAS, { tramoId, motivo: "  " }, "motivo-obligatorio");

    const r = await e.escribir(BAJAS, { tramoId, motivo });
    expect(r).toMatchObject({ tramoId, linea: "urquiza", ramal: "a1", kmDesde: 50, kmHasta: 90, pagina: 1, fila: 2 });
    for (const fecha of FECHAS) {
      expect(await kmDe("a1", fecha)).toEqual([[0, 50]]);
      const elementos = await elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha });
      expect(elementos.filter((x) => x.ramal === "a1").map((x) => `${x.tipo} ${x.kmDesde}`)).toEqual(["tramo 0"]);
    }
    expect(await situacionDe("a1", tramoId)).toBeUndefined();
    const situaciones = await situacionesALaFecha(e.base.db, { fecha: HOY });
    expect(situaciones.map((s) => s.tramoId)).toContain(await tramoEn("a1", 0));
    expect(situaciones.map((s) => s.tramoId)).not.toContain(tramoId);

    // Sigue en la base, con quién lo sacó y por qué.
    const { rows } = await sql`
      select t.km_desde::text as desde, t.vigente_hasta, c.tipo, c.autor, c.fundamento
        from red_ferroviaria.tramos t join red_ferroviaria.cambios c on c.id = t.baja_cambio_id
       where t.tramo_id = ${tramoId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([
      {
        desde: "50.000",
        vigente_hasta: null,
        tipo: "baja-de-tramo",
        autor: "usuario:u-concesionario",
        fundamento: motivo,
      },
    ]);
    expect((await e.auditoriaDe(`red-ferroviaria.tramo/${tramoId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "dar-de-baja-tramo",
      antes: { versiones: [{ kmDesde: 50, kmHasta: 90 }], situaciones: [{ situacion: "en-operacion" }] },
      despues: { motivo },
    });
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({ tipo: "red-ferroviaria.tramo-dado-de-baja", datos: { tramoId, kmDesde: 50 } });
    expect(JSON.stringify(evento)).not.toContain(motivo);

    // No se saca dos veces, y lo demás ya no lo encuentra.
    await rechazar(409, BAJAS, { tramoId, motivo }, "conflicto");
    expect((await e.pedir("GET", USUARIOS.concesionario, `/red/tramos/${tramoId}`)).statusCode).toBe(404);
  });

  it("REQ-RED-004: repetir la importación no lo trae de vuelta, y se puede volver a incorporar a propósito", async () => {
    const cuerpo = listado("a2", 2, [
      [0, 50],
      [50, 90, "sin operación"],
    ]);
    await importar(cuerpo);
    await e.escribir(BAJAS, { tramoId: await tramoEn("a2", 50), motivo });
    for (let vez = 0; vez < 2; vez += 1) {
      const repetida = await importar(cuerpo);
      expect(repetida).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, rechazadas: 1 } } });
      expect(repetida.informe.entradas).toMatchObject([{ fila: 2, motivo: "fila-sin-tramo" }]);
      expect(await kmDe("a2")).toEqual([[0, 50]]);
    }
    await rechazar(422, ENTRAN, deLaFila(2, 2, { motivo: undefined }), "motivo-obligatorio");
    const r = await e.escribir(ENTRAN, deLaFila(2, 2));
    expect(r).toMatchObject({ pagina: 2, fila: 2, kmDesde: 50, kmHasta: 90, tramosDadosDeBaja: [] });
    expect(await situacionDe("a2", r.tramoId)).toBe("sin-operacion");
    expect(await importar(cuerpo)).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 2, rechazadas: 0 } } });
    expect(await kmDe("a2")).toHaveLength(2);
    // Ya tiene tramo.
    await rechazar(409, ENTRAN, deLaFila(2, 2), "conflicto");
  });

  it("REQ-RED-007: 401 sin token, 403 a los demás roles y fuera del alcance, 404 si no está y 400 mal formada", async () => {
    await importar(listado("a3", 3, [[0, 50]]));
    const pedidos: [string, object][] = [
      [BAJAS, { tramoId: await tramoEn("a3", 0), motivo }],
      [ENTRAN, deLaFila(3, 1)],
      [CORRIGE, deLaFila(3, 1, { corregida: { kmHasta: 40 } })],
    ];
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    for (const [url, cuerpo] of pedidos) {
      const antes = await e.asentados();
      await e.rechazar(401, url, cuerpo, null);
      for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
        await e.rechazar(403, url, cuerpo, quien);
      }
      await e.rechazar(400, url, { ...cuerpo, ...(url === BAJAS ? { tramoId: "007" } : { pagina: "3" }) });
      expect(await e.asentados()).toEqual(antes);
      expect((await e.pedir("DELETE", USUARIOS.concesionario, url)).statusCode).toBe(404);
    }
    await e.rechazar(404, BAJAS, { tramoId: "999999", motivo });
    await e.rechazar(404, ENTRAN, deLaFila(3, 99));
    await e.rechazar(404, CORRIGE, deLaFila(3, 99, { corregida: { kmHasta: 40 } }));
    await e.rechazar(400, CORRIGE, deLaFila(3, 1, { corregida: {} }));
    await e.rechazar(400, CORRIGE, deLaFila(3, 1, { corregida: { kmHasta: "40" } }));
    // La fila que pasa a otro ramal pide alcance también sobre ese, y que esté en la red.
    await e.rechazar(404, CORRIGE, deLaFila(3, 1, { corregida: { ramal: "no-esta" } }));
    await nuevoRamal("u2");
    await importar(listado("u2", 4, [[0, 10]]));
    await e.rechazar(403, CORRIGE, deLaFila(4, 1, { corregida: { ramal: "a3" } }), soloU2);
  });

  it("REQ-RED-007: sin poder auditar no queda ni la baja ni el evento", async () => {
    await importar(listado("a4", 5, [[0, 50]]));
    const tramoId = await tramoEn("a4", 0);
    const antes = await e.asentados();
    await e.base.pool.query("revoke insert on auditoria.registro from crm_app");
    try {
      expect((await e.pedir("POST", USUARIOS.concesionario, BAJAS, { tramoId, motivo })).statusCode).toBe(500);
    } finally {
      await e.base.pool.query("grant insert on auditoria.registro to crm_app");
    }
    expect(await e.asentados()).toEqual(antes);
    expect(await kmDe("a4")).toEqual([[0, 50]]);
  });
});

describe("lo que el tramo tiene encima", () => {
  it("REQ-RED-007: 409 con la lista de todo lo que quedaría sin tramo, sin nombres y sin guardar nada", async () => {
    await importar(listado("b1", 11, [[0, 50]]));
    const tramoId = await tramoEn("b1", 0);
    const responsable = await asignar("b1", 10, 20);
    const parada = await cargarEstacion("b1", 12);
    const paso = await cargarPaso("b1", 13);
    await cargarObra("b1", 14);
    const segmento = await cargarSegmento("b1", 15, 30);
    const r = await rechazar(409, BAJAS, { tramoId, motivo }, "tramo-con-elementos-encima");
    expect(campos(r)).toEqual([
      `responsables/${responsable}`,
      `estaciones/${parada}`,
      `pasos-a-nivel/${paso}`,
      expect.stringMatching(/^obras-de-arte\/\d+$/),
      `segmentos-de-capa/${segmento}`,
    ]);
    expect(JSON.stringify(r)).not.toMatch(/Juan|litoral|Parada/);
  });

  it("REQ-RED-007: cuenta todos los días en que el tramo regía, no solo hoy", async () => {
    await importar(listado("b2", 12, [[0, 50]]));
    const id = await asignar("b2", 10, 20, { vigenteDesde: "2026-02-01", vigenteHasta: "2026-03-01" });
    const r = await rechazar(409, BAJAS, { tramoId: await tramoEn("b2", 0), motivo }, "tramo-con-elementos-encima");
    expect(campos(r)).toEqual([`responsables/${id}`]);
    expect(r.errores[0].mensaje).toContain("2026-02-01");
  });

  it("REQ-RED-007: también el día en que termina un límite o en que empieza un segmento de una capa", async () => {
    await importar(listado("b9", 18, [[50, 90]]));
    await cargarObra("b9", 80);
    // Mientras rige el límite la obra está fuera de la concesión; cuando termina, no.
    await e.escribir(LIMITES, limite("b9", 50, { vigenteHasta: "2026-03-01" }));
    const obra = await rechazar(409, BAJAS, { tramoId: await tramoEn("b9", 50), motivo }, "tramo-con-elementos-encima");
    expect(campos(obra)).toEqual([expect.stringMatching(/^obras-de-arte\/\d+$/)]);
    expect(obra.errores[0].mensaje).toContain("2026-03-01");

    await importar(listado("b10", 19, [[0, 50]]));
    const segmento = await cargarSegmento("b10", 10, 20, "2026-02-01");
    const capa = await rechazar(409, BAJAS, { tramoId: await tramoEn("b10", 0), motivo }, "tramo-con-elementos-encima");
    expect(campos(capa)).toEqual([`segmentos-de-capa/${segmento}`]);
    expect(capa.errores[0].mensaje).toContain("2026-02-01");
  });

  it("REQ-RED-007: lo que sigue sobre otro tramo no frena; una asignación que queda cubierta a medias, sí", async () => {
    await importar(
      listado("b3", 13, [
        [0, 50],
        [50, 90],
      ]),
    );
    await cargarEstacion("b3", 50);
    const id = await asignar("b3", 40, 60);
    const tramoId = await tramoEn("b3", 50);
    const r = await rechazar(409, BAJAS, { tramoId, motivo }, "tramo-con-elementos-encima");
    expect(campos(r)).toEqual([`responsables/${id}`]);
    expect(r.errores[0].mensaje).toContain("km 50,000 a 60,000");
  });

  it("REQ-RED-004: una fila corregida se controla igual", async () => {
    await importar(listado("b4", 14, [[0, 50]]));
    const paso = await cargarPaso("b4", 45);
    const corta = deLaFila(14, 1, { corregida: { kmHasta: 40 } });
    const r = await rechazar(409, CORRIGE, corta, "tramo-con-elementos-encima");
    expect(campos(r)).toEqual([`pasos-a-nivel/${paso}`]);
    await e.escribir(CORRIGE, deLaFila(14, 1, { corregida: { kmHasta: 46 } }));
    expect(await kmDe("b4")).toEqual([[0, 46]]);
  });

  it("REQ-RED-007: en lugar de dos tramos con distinta vigencia, cuenta también el día en que empezó el más nuevo", async () => {
    await importar(listado("b8", 61, [[10, 30]]));
    await e.escribir(BAJAS, { tramoId: await tramoEn("b8", 10), motivo });
    await importar(listado("b8", 62, [[0, 20]]));
    await importar({ ...listado("b8", 63, [[20, 40]]), vigenteDesde: "2026-03-01" });
    // Rigen desde el 2026-01-01, antes que el tramo que tienen debajo.
    const parada = await cargarEstacion("b8", 35);
    const paso = await cargarPaso("b8", 35);
    await cargarObra("b8", 35);
    const enLugarDe = [await tramoEn("b8", 0), await tramoEn("b8", 20)];
    const r = await rechazar(409, ENTRAN, deLaFila(61, 1, { enLugarDe }), "tramo-con-elementos-encima");
    expect(campos(r)).toEqual([
      `estaciones/${parada}`,
      `pasos-a-nivel/${paso}`,
      expect.stringMatching(/^obras-de-arte\/\d+$/),
    ]);
    for (const mensaje of mensajes(r)) expect(mensaje).toContain("2026-03-01");
    expect(await kmDe("b8")).toEqual([
      [0, 20],
      [20, 40],
    ]);
  });

  it("REQ-RED-003: si al tramo ya se le cambió algo, sacarlo se pide a propósito", async () => {
    await importar(listado("b5", 15, [[0, 50]]));
    const tramoId = await tramoEn("b5", 0);
    await e.escribir("/red/correcciones/progresivas", {
      tramoId,
      kmDesde: 1,
      kmHasta: 51,
      acto: "Nota AC 8/2026",
      actoFecha: "2026-05-01",
      motivo,
    });
    await rechazar(409, BAJAS, { tramoId, motivo }, "tramo-con-cambios-posteriores");
    await e.escribir(BAJAS, { tramoId, motivo, descartarCambios: true });
    for (const fecha of FECHAS) expect(await kmDe("b5", fecha)).toEqual([]);
  });

  it("REQ-RED-007: un tramo con un acto del Concedente no se saca como un error de carga", async () => {
    await importar(listado("b6", 16, [[0, 50]]));
    const tramoId = await tramoEn("b6", 0);
    await e.base.pool.query("update red_ferroviaria.tramos set vigente_hasta = '2026-05-01' where id = $1", [tramoId]);
    await rechazar(409, BAJAS, { tramoId, motivo }, "tramo-con-acto-del-concedente");
  });
});

describe("con un pedido de desafectación", () => {
  it("REQ-RED-007: tampoco se saca un tramo que está en un pedido al Concedente", async () => {
    await importar(listado("b7", 17, [[0, 50]]));
    const tramoId = await tramoEn("b7", 0);
    await pedirDesafectacion(
      e.base.db,
      {
        tramoIds: [tramoId],
        comunicacion: "Nota 101/2026",
        razones: "Sin interés para la explotación",
        pedidoEl: HOY,
        obrasAdicionalesEnCurso: [],
      },
      { actor: "usuario:u-concesionario" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    await rechazar(409, BAJAS, { tramoId, motivo }, "tramo-con-acto-del-concedente");
    const corregida = { kmHasta: 45 };
    await rechazar(409, CORRIGE, deLaFila(17, 1, { corregida }), "tramo-con-acto-del-concedente");
  });
});

describe("corregir una fila mal cargada", () => {
  it("REQ-RED-004: el tramo queda con los datos corregidos, y lo que decía la fila no se pierde", async () => {
    const cuerpo = listado("c1", 21, [[0, 50]]);
    await importar(cuerpo);
    const viejo = await tramoEn("c1", 0);
    const pedido = deLaFila(21, 1, { corregida: { kmHasta: 45.5, longitudImpresa: 45.5, situacion: "sin-operacion" } });
    await rechazar(422, CORRIGE, { ...pedido, motivo: "" }, "motivo-obligatorio");
    await rechazar(422, CORRIGE, deLaFila(21, 1, { corregida: { kmHasta: 0 } }), "fila-invalida");
    await rechazar(409, CORRIGE, deLaFila(21, 1, { corregida: { kmHasta: 50 } }), "conflicto");

    const r = await e.escribir(CORRIGE, pedido);
    expect(r).toMatchObject({
      antes: { ramal: "c1", kmDesde: 0, kmHasta: 50, situacion: "en-operacion" },
      ahora: { ramal: "c1", kmDesde: 0, kmHasta: 45.5, situacion: "sin-operacion" },
      tramoDadoDeBaja: viejo,
    });
    expect(r.tramoId).not.toBe(viejo);
    for (const fecha of FECHAS) expect(await kmDe("c1", fecha)).toEqual([[0, 45.5]]);
    expect(await situacionDe("c1", r.tramoId)).toBe("sin-operacion");

    const { rows } = await sql<{ id: string }>`
      select f.id::text as id, f.km_hasta::text as decia, c.km_hasta::text as dice, k.autor, k.fundamento
        from red_ferroviaria.tramos_del_listado f
        join red_ferroviaria.correcciones_de_filas_del_listado c on c.fila_id = f.id
        join red_ferroviaria.cambios k on k.id = c.cambio_id where f.pagina = 21`.execute(e.base.db);
    expect(rows).toEqual([
      {
        id: expect.any(String),
        decia: "50.000",
        dice: "45.500",
        autor: "usuario:u-concesionario",
        fundamento: motivo,
      },
    ]);
    expect((await e.auditoriaDe(`red-ferroviaria.fila-del-listado/${rows[0]?.id}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "corregir-fila-del-listado",
      antes: { kmHasta: 50 },
      despues: { kmHasta: 45.5, motivo },
    });
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({ tipo: "red-ferroviaria.fila-del-listado-corregida", datos: { tramoId: r.tramoId } });
    expect(JSON.stringify(evento)).not.toContain(motivo);

    // Con la planilla vieja, el informe dice que vale lo corregido; con la planilla ya arreglada, también.
    const repetida = await importar(cuerpo);
    expect(repetida).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, rechazadas: 0 } } });
    expect(repetida.informe.entradas).toMatchObject([{ fila: 1, motivo: "fila-corregida" }]);
    const arreglada = await importar(listado("c1", 21, [[0, 45.5, "sin operación"]]));
    expect(arreglada).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, rechazadas: 0 } } });
    expect(await tramosDe("c1")).toMatchObject([{ tramoId: r.tramoId, kmHasta: 45.5 }]);
    const otra = await importar(listado("c1", 21, [[0, 44]]));
    expect(otra.informe.entradas).toMatchObject([{ motivo: "fila-ya-cargada-con-otros-datos" }]);
    // Otra manera de escribir el código del ramal es otro dato, como antes de poder corregir.
    const otroCodigo = await importar(listado("C1", 21, [[0, 45.5, "sin operación"]]));
    expect(otroCodigo.informe.entradas).toMatchObject([{ motivo: "fila-ya-cargada-con-otros-datos" }]);
  });

  it("REQ-RED-004: lo que no cambia el tramo no lo toca, y una segunda corrección parte de la primera", async () => {
    await importar(listado("c2", 22, [[0, 50]]));
    const tramoId = await tramoEn("c2", 0);
    const r = await e.escribir(CORRIGE, deLaFila(22, 1, { corregida: { entre: "A – C", vias: 2 } }));
    expect(r).toMatchObject({ tramoId, tramoDadoDeBaja: null, ahora: { entre: "A – C", vias: 2 } });
    const otra = await e.escribir(CORRIGE, deLaFila(22, 1, { corregida: { kmHasta: 60 } }));
    expect(otra).toMatchObject({ antes: { vias: 2, kmHasta: 50 }, ahora: { vias: 2, kmHasta: 60 } });
    expect(await kmDe("c2")).toEqual([[0, 60]]);
  });

  it("REQ-RED-004: con dos correcciones vale la última, al repetir la importación y al incorporar la fila", async () => {
    const cuerpo = listado("c7", 27, [[0, 50]]);
    await importar(cuerpo);
    await e.escribir(CORRIGE, deLaFila(27, 1, { corregida: { kmHasta: 60 } }));
    await e.escribir(CORRIGE, deLaFila(27, 1, { corregida: { kmHasta: 70 } }));
    const { informe } = await importar(cuerpo);
    const corregida = informe.entradas.filter((x: { motivo: string }) => x.motivo === "fila-corregida");
    expect(corregida).toMatchObject([{ fila: 1, detalle: expect.stringContaining("70,000") }]);
    await e.escribir(BAJAS, { tramoId: await tramoEn("c7", 0), motivo });
    expect(await e.escribir(ENTRAN, deLaFila(27, 1))).toMatchObject({ kmDesde: 0, kmHasta: 70 });
    expect(await kmDe("c7")).toEqual([[0, 70]]);
  });

  it("REQ-RED-004: el ramal corregido tiene que ser de la misma línea", async () => {
    await importar(listado("c8", 28, [[0, 50]]));
    await e.escribir(`${CARGA}/lineas`, { codigo: "belgrano", nombre: "Belgrano" });
    await e.escribir(`${CARGA}/ramales`, { id: "cc-norte", linea: "belgrano", nombre: "CC Norte" });
    const r = await rechazar(409, CORRIGE, deLaFila(28, 1, { corregida: { ramal: "cc-norte" } }), "conflicto");
    expect(r.detail).toContain("es de la línea belgrano");
  });

  it("REQ-RED-002: la fila corregida pasa a otro ramal, y no se superpone con otro tramo", async () => {
    await importar(listado("c3", 23, [[0, 50]]));
    await importar(listado("c4", 24, [[50, 90]]));
    await rechazar(409, CORRIGE, deLaFila(23, 1, { corregida: { ramal: "c4", kmHasta: 60 } }), "tramo-superpuesto");
    await e.escribir(CORRIGE, deLaFila(23, 1, { corregida: { ramal: "c4" } }));
    expect(await kmDe("c3")).toEqual([]);
    expect(await kmDe("c4")).toEqual([
      [0, 50],
      [50, 90],
    ]);
    expect((await importar(listado("c3", 23, [[0, 50]]))).nuevos).toBe(0);
    expect(await kmDe("c3")).toEqual([]);
  });

  it("REQ-RED-007: corrige la que está fuera de la concesión y cruza otro límite, y entonces la baja del límite pasa", async () => {
    await nuevoRamal("c5");
    await e.escribir(LIMITES, limite("c5", 50));
    await importar(listado("c5", 25, [[50, 90]]));
    await e.escribir(LIMITES, limite("c5", 70));
    const baja = { ramal: "c5", km: 50, vigenteDesde: DESDE, motivo, incorporarTramos: true };
    await rechazar(409, BAJAS_DE_LIMITES, baja, "fila-cruza-limite");

    // Corregirla mal, para que siga cruzando el que vale, no.
    await rechazar(409, CORRIGE, deLaFila(25, 1, { corregida: { kmHasta: 80 } }), "fila-cruza-limite");
    const r = await e.escribir(CORRIGE, deLaFila(25, 1, { corregida: { kmHasta: 70 } }));
    expect(r).toMatchObject({ tramoId: null, tramoDadoDeBaja: null });
    expect(await kmDe("c5")).toEqual([]);
    const dada = await e.escribir(BAJAS_DE_LIMITES, baja);
    expect(dada.tramosIncorporados).toMatchObject([{ kmDesde: 50, kmHasta: 70, pagina: 25, fila: 1 }]);
    expect(await kmDe("c5")).toEqual([[50, 70]]);
    expect((await importar(listado("c5", 25, [[50, 90]]))).nuevos).toBe(0);
    expect(await kmDe("c5")).toEqual([[50, 70]]);
  });

  it("REQ-RED-007: una fila con tramo no puede quedar más allá de un límite", async () => {
    await nuevoRamal("c6");
    await e.escribir(LIMITES, limite("c6", 50));
    await importar(listado("c6", 26, [[0, 50]]));
    const corregida = { kmDesde: 60, kmHasta: 90 };
    await rechazar(409, CORRIGE, deLaFila(26, 1, { corregida }), "fila-fuera-de-la-concesion");
  });
});

describe("dos filas superpuestas", () => {
  it("REQ-RED-002: entra la que se cargó primero y se puede elegir la otra", async () => {
    await nuevoRamal("d1");
    await e.escribir(LIMITES, limite("d1", 20));
    await importar(listado("d1", 31, [[20, 40]]));
    await importar(listado("d1", 32, [[20, 45]]));
    await e.escribir(BAJAS_DE_LIMITES, { ramal: "d1", km: 20, vigenteDesde: DESDE, motivo, incorporarTramos: true });
    expect(await kmDe("d1")).toEqual([[20, 40]]);
    const primera = await tramoEn("d1", 20);
    await cargarPaso("d1", 30);

    const r = await rechazar(409, ENTRAN, deLaFila(32, 1), "tramo-superpuesto");
    expect(mensajes(r)).toEqual([`el tramo ${primera} (km 20,000 a 40,000)`]);
    await rechazar(409, ENTRAN, deLaFila(32, 1, { enLugarDe: [primera, "1"] }), "conflicto");
    const elegida = await e.escribir(ENTRAN, deLaFila(32, 1, { enLugarDe: [primera] }));
    expect(elegida).toMatchObject({ kmDesde: 20, kmHasta: 45, tramosDadosDeBaja: [primera] });
    expect(await tramosDe("d1")).toMatchObject([{ tramoId: elegida.tramoId, kmDesde: 20, kmHasta: 45 }]);
    expect(await e.ultimoEvento()).toMatchObject({
      tipo: "red-ferroviaria.fila-del-listado-incorporada",
      datos: { tramoId: elegida.tramoId, enLugarDe: [primera] },
    });
    // El motivo es texto libre: queda en la auditoría y no viaja en el evento.
    expect(JSON.stringify(await e.ultimoEvento())).not.toContain(motivo);
    const { rows } = await sql<{ id: string }>`
      select id::text as id from red_ferroviaria.tramos_del_listado where pagina = 32`.execute(e.base.db);
    expect((await e.auditoriaDe(`red-ferroviaria.fila-del-listado/${rows[0]?.id}`)).at(-1)).toMatchObject({
      accion: "incorporar-fila-del-listado",
      despues: { tramoId: elegida.tramoId, enLugarDe: [primera], motivo },
    });

    // Repetir los dos listados no cambia lo elegido.
    expect((await importar(listado("d1", 31, [[20, 40]]))).informe.entradas).toMatchObject([
      { motivo: "fila-sin-tramo" },
    ]);
    expect(await importar(listado("d1", 32, [[20, 45]]))).toMatchObject({
      nuevos: 0,
      informe: { filas: { cargadas: 1 } },
    });
    expect(await kmDe("d1")).toEqual([[20, 45]]);
  });

  it("REQ-RED-002: la que rechazó la importación entra al repetirla, después de sacar la primera", async () => {
    const cuerpo = listado("d2", 33, [
      [0, 40],
      [0, 45],
    ]);
    expect((await importar(cuerpo)).informe.entradas).toMatchObject([{ fila: 2, motivo: "superposicion" }]);
    await e.escribir(BAJAS, { tramoId: await tramoEn("d2", 0), motivo });
    expect(await importar(cuerpo)).toMatchObject({ nuevos: 1 });
    expect(await kmDe("d2")).toEqual([[0, 45]]);
    expect(await importar(cuerpo)).toMatchObject({ nuevos: 0 });
    expect(await kmDe("d2")).toEqual([[0, 45]]);
  });
});

describe("repetir la importación con una fila sin tramo que se corrigió", () => {
  it("REQ-RED-004: no le ocupa los km a la que sí tiene su tramo", async () => {
    await nuevoRamal("d3");
    await e.escribir(LIMITES, limite("d3", 50));
    const cuerpo = listado("d3", 34, [
      [50, 90],
      [0, 50],
    ]);
    await importar(cuerpo);
    await e.escribir(CORRIGE, deLaFila(34, 1, { corregida: { kmDesde: 30, kmHasta: 50 } }));
    const { nuevos, informe } = await importar(cuerpo);
    expect(nuevos).toBe(0);
    expect(informe.filas).toMatchObject({ cargadas: 1, rechazadas: 1 });
    expect(informe.entradas).toMatchObject([{ fila: 1, estado: "rechazada", motivo: "fila-sin-tramo" }]);
    expect(await kmDe("d3")).toEqual([[0, 50]]);
  });

  it("REQ-RED-004: ni a una fila nueva del mismo archivo, que entra", async () => {
    await nuevoRamal("d4");
    await e.escribir(LIMITES, limite("d4", 50));
    await importar(listado("d4", 35, [[50, 90]]));
    await e.escribir(CORRIGE, deLaFila(35, 1, { corregida: { kmDesde: 0, kmHasta: 50 } }));
    const { nuevos, informe } = await importar(
      listado("d4", 35, [
        [50, 90],
        [0, 45],
      ]),
    );
    expect(nuevos).toBe(1);
    expect(informe.entradas).toMatchObject([{ fila: 1, motivo: "fila-sin-tramo" }]);
    expect(await kmDe("d4")).toEqual([[0, 45]]);
  });

  it("REQ-RED-002: si corregida ya no se superpone con el tramo que la dejó afuera, el informe no lo dice más", async () => {
    await nuevoRamal("d5");
    await e.escribir(LIMITES, limite("d5", 20));
    await importar(listado("d5", 36, [[20, 40]]));
    const segunda = listado("d5", 37, [[20, 45]]);
    await importar(segunda);
    await e.escribir(BAJAS_DE_LIMITES, { ramal: "d5", km: 20, vigenteDesde: DESDE, motivo, incorporarTramos: true });
    // Mientras se superpone, el motivo es ese (T1-433).
    expect((await importar(segunda)).informe.entradas).toMatchObject([{ fila: 1, motivo: "superposicion" }]);
    await e.escribir(CORRIGE, deLaFila(37, 1, { corregida: { kmDesde: 40 } }));
    expect((await importar(segunda)).informe.entradas).toMatchObject([{ fila: 1, motivo: "fila-sin-tramo" }]);
    await e.escribir(ENTRAN, deLaFila(37, 1));
    expect(await kmDe("d5")).toEqual([
      [20, 40],
      [40, 45],
    ]);
  });
});

describe("dar de baja un límite con filas a las que se les sacó el tramo", () => {
  const bajaDelLimite = (ramal: string) => ({ ramal, km: 50, vigenteDesde: DESDE, motivo, incorporarTramos: true });

  it("REQ-RED-007: no las trae de vuelta, y la respuesta dice cuáles quedan sin tramo y cómo se incorporan", async () => {
    const cuerpo = listado("g1", 71, [
      [0, 50],
      [50, 90],
    ]);
    await importar(cuerpo);
    await cargarObra("g1", 80);
    await e.escribir(BAJAS, { tramoId: await tramoEn("g1", 50), motivo, limite: sinRamal(50) });
    // Con el límite, la fila sigue cargada, fuera de la concesión.
    const { informe } = await importar(cuerpo);
    expect(informe.filas).toMatchObject({ cargadas: 2, rechazadas: 0 });
    expect(informe.entradas).toMatchObject([{ fila: 2, estado: "observada", motivo: "fuera-de-la-concesion" }]);

    const r = await e.escribir(BAJAS_DE_LIMITES, bajaDelLimite("g1"));
    expect(r).toMatchObject({
      tramosIncorporados: [],
      cambiosDeAlcance: [{ tipo: "obra-de-arte", km: 80, alcance: "concesion" }],
    });
    const detalle = expect.stringMatching(/^Su tramo se dio de baja .*incorporaciones-de-filas/);
    expect(r.filasQueNoEntran).toEqual([
      { kmDesde: 50, kmHasta: 90, pagina: 71, fila: 2, motivo: "fila-sin-tramo", detalle },
    ]);
    expect(await e.ultimoEvento()).toEqual({ tipo: "red-ferroviaria.limite-dado-de-baja", datos: r });
    expect(await kmDe("g1")).toEqual([[0, 50]]);
    await e.escribir(ENTRAN, deLaFila(71, 2));
    expect(await kmDe("g1")).toHaveLength(2);
  });

  it("REQ-RED-007: tampoco a la que se había cargado fuera; la que no estaba más allá o ya está cubierta no se nombra", async () => {
    await nuevoRamal("g2");
    await e.escribir(LIMITES, limite("g2", 50));
    await importar(listado("g2", 72, [[50, 90]]));
    await e.escribir(CORRIGE, deLaFila(72, 1, { corregida: { kmDesde: 0, kmHasta: 50 } }));
    const { tramoId } = await e.escribir(ENTRAN, deLaFila(72, 1));
    await e.escribir(BAJAS, { tramoId, motivo });
    const r = await e.escribir(BAJAS_DE_LIMITES, bajaDelLimite("g2"));
    expect(r).toMatchObject({ tramosIncorporados: [], filasQueNoEntran: [] });
    expect(await kmDe("g2")).toEqual([]);

    // La fila 1 cruza el límite que se da de baja; a la 2, que se cargó después, la cubre el tramo de la 3.
    await importar(listado("g3", 73, [[0, 60]]));
    await importar(listado("g3", 74, [[60, 90]]));
    for (const desde of [0, 60]) await e.escribir(BAJAS, { tramoId: await tramoEn("g3", desde), motivo });
    await e.escribir(LIMITES, limite("g3", 50));
    await importar(listado("g3", 75, [[60, 95]]));
    const otra = await e.escribir(BAJAS_DE_LIMITES, bajaDelLimite("g3"));
    expect(otra.tramosIncorporados).toMatchObject([{ pagina: 75, kmDesde: 60, kmHasta: 95 }]);
    expect(otra.filasQueNoEntran).toMatchObject([{ pagina: 73, fila: 1, motivo: "fila-sin-tramo" }]);
  });
});

describe("volver a cargar un límite que un tramo cruza", () => {
  /** Se cargó el límite, se dio de baja, y al repetir el listado entró la fila que lo cruzaba. */
  const conElTramoCruzado = async (ramal: string, pagina: number) => {
    await nuevoRamal(ramal);
    await e.escribir(LIMITES, limite(ramal, 50));
    const cuerpo = listado(ramal, pagina, [[0, 100]]);
    await importar(cuerpo);
    await e.escribir(BAJAS_DE_LIMITES, { ramal, km: 50, vigenteDesde: DESDE, motivo });
    expect((await importar(cuerpo)).nuevos).toBe(1);
    const otraVez = limite(ramal, 50, { volverACargar: true });
    await rechazar(409, LIMITES, otraVez, "tramo-cruza-limite");
    return { cuerpo, otraVez };
  };

  it("REQ-RED-007: se corrige la fila hasta el límite, o se saca el tramo, y el límite se vuelve a cargar", async () => {
    const e1 = await conElTramoCruzado("e1", 41);
    await e.escribir(CORRIGE, deLaFila(41, 1, { corregida: { kmHasta: 50 } }));
    await e.escribir(LIMITES, e1.otraVez);
    expect(await kmDe("e1")).toEqual([[0, 50]]);
    expect((await importar(e1.cuerpo)).nuevos).toBe(0);
    expect(await kmDe("e1")).toEqual([[0, 50]]);

    const e2 = await conElTramoCruzado("e2", 42);
    await e.escribir(BAJAS, { tramoId: await tramoEn("e2", 0), motivo });
    await e.escribir(LIMITES, e2.otraVez);
    expect(await kmDe("e2")).toEqual([]);
  });

  it("REQ-RED-007: con estaciones y obras más allá, el límite se carga en el mismo pedido", async () => {
    const { cuerpo } = await conElTramoCruzado("e3", 43);
    await cargarEstacion("e3", 80);
    await cargarObra("e3", 90);
    const pedido = deLaFila(43, 1, { corregida: { kmHasta: 50 } });
    const r = await rechazar(409, CORRIGE, pedido, "tramo-con-elementos-encima");
    expect(r.errores).toHaveLength(2);
    // Con el mismo control que el alta de un límite.
    await rechazar(409, CORRIGE, { ...pedido, limite: sinRamal(50) }, "limite-dado-de-baja");
    await rechazar(
      422,
      CORRIGE,
      { ...pedido, limite: sinRamal(50, { vigenteDesde: "2062-01-01" }) },
      "cambio-invalido",
    );
    const hecho = await e.escribir(CORRIGE, { ...pedido, limite: sinRamal(50, { volverACargar: true }) });
    expect(hecho).toMatchObject({ limite: { ramal: "e3", km: 50 }, ahora: { kmHasta: 50 } });
    expect(await kmDe("e3")).toEqual([[0, 50]]);
    expect((await importar(cuerpo)).nuevos).toBe(0);

    // Lo mismo al sacar el tramo entero; un paso a nivel más allá frena igual, porque no lleva esa marca.
    await conElTramoCruzado("e4", 44);
    await cargarEstacion("e4", 80);
    const tramoId = await tramoEn("e4", 0);
    await e.escribir(BAJAS, { tramoId, motivo, limite: sinRamal(50, { volverACargar: true }) });
    await conElTramoCruzado("e5", 45);
    const paso = await cargarPaso("e5", 80);
    const conPaso = { tramoId: await tramoEn("e5", 0), motivo, limite: sinRamal(50, { volverACargar: true }) };
    const frena = await rechazar(409, BAJAS, conPaso, "tramo-con-elementos-encima");
    expect(campos(frena)).toEqual([`pasos-a-nivel/${paso}`]);
  });

  it("REQ-RED-007: el límite del mismo pedido no puede dejar otro tramo más allá", async () => {
    await importar(
      listado("e6", 46, [
        [0, 50],
        [50, 90],
      ]),
    );
    const pedido = { tramoId: await tramoEn("e6", 0), motivo, limite: sinRamal(50) };
    await rechazar(409, BAJAS, pedido, "tramos-mas-alla-del-limite");
  });
});

describe("a la vez y con el Acta de Toma de Posesión", () => {
  it("REQ-RED-007: dos personas a la vez: una saca el tramo y la otra recibe 409", async () => {
    await importar(listado("f1", 51, [[0, 50]]));
    const cuerpo = { tramoId: await tramoEn("f1", 0), motivo };
    const respuestas = await Promise.all([
      e.pedir("POST", USUARIOS.concesionario, BAJAS, cuerpo),
      e.pedir("POST", USUARIOS.otroConcesionario, BAJAS, cuerpo),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  });

  it("REQ-RED-022: con un acta pendiente o confirmada responde 409 y no cambia nada", async () => {
    await importar(
      listado("f2", 52, [
        [0, 50],
        [50, 90],
      ]),
    );
    await e.escribir(BAJAS, { tramoId: await tramoEn("f2", 50), motivo });
    const pedidos: [string, object][] = [
      [BAJAS, { tramoId: await tramoEn("f2", 0), motivo }],
      [ENTRAN, deLaFila(52, 2)],
      [CORRIGE, deLaFila(52, 1, { corregida: { kmHasta: 40 } })],
    ];
    const { actaId } = await e.escribir("/red/actas-de-tdp", {
      linea: "urquiza",
      fechaDelActa: HOY,
      referenciaDelActa: "Acta de TdP urquiza N.º 1",
      archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64") },
    });
    for (const [url, cuerpo] of pedidos) await rechazar(409, url, cuerpo, "acta-de-tdp-pendiente");
    await e.escribir(`/red/actas-de-tdp/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
    await e.escribir(ENTRAN, deLaFila(52, 2));

    await registrarActaDeTdP(
      e.base.db,
      { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP urquiza N.º 1" },
      { actor: "usuario:u-concesionario" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    for (const [url, cuerpo] of pedidos) await rechazar(409, url, cuerpo, "carga-inicial-cerrada");
  });
});
