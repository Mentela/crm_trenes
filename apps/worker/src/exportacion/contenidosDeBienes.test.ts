// El informe conjunto y el inventario inicial en la exportación completa (T1-509; REQ-PLA-011 y REQ-PLA-003; Ley 25.326,
// art. 4; contrato 5.4.2 y 9.6.7; técnico 9.2.6), contra PostgreSQL y S3 reales (ADR 0006). Sin los reservados salen con
// «[reservado]» en lo que nombra a una persona, y cada valor se busca en todos los archivos del paquete.
import { type Kysely, sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BienesCargados, cargarBienes, huellaDelContenido, type Linea } from "./bienesPorLaApi.test-utils.ts";
import {
  archivosCon,
  columnasDe,
  excluidas,
  exportarPaquete,
  filas,
  type Paquete,
  tratadas,
} from "./buscarEnElPaquete.test-utils.ts";
import { leerInformesConHuellaSinSal, reservarContenidosDeBienes } from "./contenidosDeBienes.ts";
import { type EntornoDeExportacion, prepararEntornoDeExportacion } from "./pruebas.test-utils.ts";

const R = "[reservado]";
const INFORMES = "bienes/informes_conjuntos.csv";
const INVENTARIOS = "bienes/inventarios_iniciales.csv";
const COLUMNAS = ["informes_conjuntos.contenido", "inventarios_iniciales.contenido"];

/**
 * La lista blanca y lo que se tapa, escritas acá y no leídas del código: un campo nuevo del contenido hace fallar el test
 * hasta que alguien decide si nombra a una persona, y lo agrega a una de las dos y a la regla.
 */
const DEL_BIEN = {
  salen: [
    "bienId",
    "tipo",
    "descripcion",
    "ramal",
    "existencia",
    "enDiscrepancia",
    ...[
      "id",
      "bienId",
      "empresaId",
      "existencia",
      "estadoFisico",
      "contratosYGravamenes[].tipo",
      "fecha",
      "version",
    ].map((c) => `relevamiento.${c}`),
    ...["registradoPor", "registradoEn", "actualizadoPor", "actualizadoEn"].map((c) => `relevamiento.${c}`),
    ...["id", "bienId", "empresaId", "texto", "datoDelAnexo.campo", "datoDelAnexo.valor", "pideDesafectacion"].map(
      (c) => `observaciones[].${c}`,
    ),
    ...["registradaPor", "registradaEn"].map((c) => `observaciones[].${c}`),
    ...["id", "huella", "capturadaEn", "registradaPor", "registradaEn"].map((c) => `observaciones[].fotos[].${c}`),
    ...["id", "bienId", "empresaId", "linea", "ramal", "caracter", "desde", "liberadaEl", "version"].map(
      (c) => `ocupaciones[].${c}`,
    ),
    ...["poligono[].lat", "poligono[].lon", "tramo.ramal", "tramo.kmDesde", "tramo.kmHasta"].map(
      (c) => `ocupaciones[].zona.${c}`,
    ),
    ...["registradaPor", "registradaEn", "actualizadaPor", "actualizadaEn"].map((c) => `ocupaciones[].${c}`),
  ].map((c) => `bienes[].${c}`),
  seTapan: [
    "bienes[].relevamiento.estadoJuridico",
    "bienes[].relevamiento.contratosYGravamenes[].descripcion",
    "bienes[].relevamiento.contratosYGravamenes[].referencia",
    "bienes[].relevamiento.responsable",
    "bienes[].observaciones[].fotos[].nombre",
    "bienes[].observaciones[].fotos[].autor",
    "bienes[].ocupaciones[].detalle",
  ],
};
const DEL_INVENTARIO = {
  salen: [
    ...DEL_BIEN.salen,
    ...["version", "km", "estado"].map((c) => `bienes[].${c}`),
    ...["empresaId", "linea", "informeConjuntoId", "fechaDelActa", "referenciaDelActa"],
  ],
  seTapan: [...DEL_BIEN.seTapan, "sal"],
};
/** No se guarda en el contenido, pero su tipo la admite: tapada por si algún día se guarda. */
const IDENTIDAD = "bienes[].ocupaciones[].identidad";

const ordenadas = (rutas: Iterable<string>) => [...new Set(rutas)].sort();

/** Las rutas de los valores simples de un JSON. */
function rutasDe(valor: unknown, ruta = ""): string[] {
  if (Array.isArray(valor)) return valor.flatMap((elemento) => rutasDe(elemento, `${ruta}[]`));
  if (typeof valor !== "object" || valor === null) return [ruta];
  return Object.entries(valor).flatMap(([clave, v]) => rutasDe(v, ruta ? `${ruta}.${clave}` : clave));
}
/** Lo mismo, de un esquema JSON de la API. */
function rutasDelEsquema(esquema: Record<string, unknown>, ruta = ""): string[] {
  const { properties, items } = esquema as { properties?: Record<string, object>; items?: Record<string, unknown> };
  if (items) return rutasDelEsquema(items, `${ruta}[]`);
  if (!properties) return [ruta];
  return Object.entries(properties).flatMap(([clave, v]) =>
    rutasDelEsquema(v as Record<string, unknown>, ruta ? `${ruta}.${clave}` : clave),
  );
}

// biome-ignore lint/suspicious/noExplicitAny: el contenido, tal como lo lee quien recibe el paquete.
type Contenido = any;

let entorno: EntornoDeExportacion;
let cargados: BienesCargados;
let conReservados: Paquete;
let sinReservados: Paquete;

const contenidoDe = (paquete: Paquete, archivo: string, id: string): Contenido =>
  JSON.parse(filas(paquete, archivo).find((f) => f.id === id)?.contenido || "null");
const informe = (paquete: Paquete, linea: Linea) => contenidoDe(paquete, INFORMES, cargados.lineas[linea].informeId);
const inventario = (paquete: Paquete, linea: Linea) =>
  contenidoDe(paquete, INVENTARIOS, cargados.lineas[linea].inventarioId);

/** Lo que tiene que salir, armado a mano desde el original: la marca en lo que nombra a una persona y lo demás igual. */
const tapado = (contenido: Contenido): Contenido => ({
  ...contenido,
  ...("sal" in contenido ? { sal: R } : {}),
  bienes: contenido.bienes.map((bien: Contenido) => ({
    ...bien,
    relevamiento: {
      ...bien.relevamiento,
      responsable: R,
      estadoJuridico: bien.relevamiento.estadoJuridico && R,
      contratosYGravamenes: bien.relevamiento.contratosYGravamenes.map((c: Contenido) => ({
        ...c,
        descripcion: R,
        referencia: c.referencia && R,
      })),
    },
    observaciones: bien.observaciones.map((o: Contenido) => ({
      ...o,
      fotos: o.fotos.map((f: Contenido) => ({ ...f, nombre: R, autor: R })),
    })),
    ocupaciones: bien.ocupaciones.map((o: Contenido) => ({ ...o, detalle: R })),
  })),
});

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
  cargados = await cargarBienes(entorno);
  conReservados = await exportarPaquete(entorno, true);
  sinReservados = await exportarPaquete(entorno, false);
}, 180_000);

afterAll(() => entorno?.cerrar());

describe("los dos contenidos en el paquete", () => {
  it("REQ-PLA-011: sin los reservados salen con la marca solo en lo que nombra a una persona y todo lo demás igual", () => {
    for (const leer of [informe, inventario]) {
      const original = leer(conReservados, "belgrano");
      expect(original.bienes).toHaveLength(2);
      expect(leer(sinReservados, "belgrano")).toEqual(tapado(original));
    }
    expect(contenidoDe(sinReservados, INFORMES, cargados.informeSinPedido)).toEqual({
      bienes: [{ bienId: "bie-otro", relevamiento: { responsable: R } }],
    });
    for (const columna of COLUMNAS) {
      expect(tratadas(sinReservados, "bienes")).toContain(columna);
      expect(excluidas(sinReservados, "bienes")).not.toContain(columna);
    }
  });

  it("REQ-PLA-011: con los reservados salen como están en la base, y el manifiesto no habla de nada tapado", async () => {
    for (const [archivo, tabla] of [
      [INFORMES, "informes_conjuntos"],
      [INVENTARIOS, "inventarios_iniciales"],
    ] as const) {
      const { rows } = await sql<{ id: string; contenido: string }>`
        select id, contenido::text from ${sql.table(`bienes.${tabla}`)} order by id`.execute(entorno.base.db);
      expect(rows.length).toBeGreaterThan(2);
      expect(filas(conReservados, archivo).map(({ id, contenido }) => ({ id, contenido }))).toEqual(rows);
    }
    expect(conReservados.manifiesto).not.toHaveProperty("contenidosTapados");
    expect(conReservados.manifiesto.notas.join()).not.toContain("inventarios_iniciales");
    expect(tratadas(conReservados, "bienes")).toEqual([]);
  });

  it("REQ-PLA-011 y REQ-PLA-003: ningún valor que nombra a una persona, ni el valor al azar, está en ningún archivo sin los reservados", () => {
    expect(ordenadas(cargados.porCampo.keys())).toEqual(ordenadas(DEL_BIEN.seTapan));
    for (const [campo, valores] of cargados.porCampo) {
      for (const valor of valores) {
        expect(archivosCon(conReservados, valor), campo).toEqual(expect.arrayContaining([INFORMES, INVENTARIOS]));
        expect(archivosCon(sinReservados, valor), campo).toEqual([]);
      }
    }
    expect(cargados.otros.length).toBeGreaterThan(15);
    for (const valor of cargados.otros) {
      expect(archivosCon(conReservados, valor).length, valor).toBeGreaterThan(0);
      expect(archivosCon(sinReservados, valor), valor).toEqual([]);
    }
    // El del rechazado y el del congelado de Belgrano, y el del congelado de San Martín.
    expect(cargados.sales).toHaveLength(3);
    for (const sal of cargados.sales) {
      expect(archivosCon(conReservados, sal)).toContain("bienes/pedidos_de_congelamiento.csv");
      const bytes = Buffer.from(sal, "hex");
      for (const forma of [sal, sal.toUpperCase(), sal.slice(0, 24), bytes.toString("base64").slice(0, 24)]) {
        expect(archivosCon(sinReservados, forma)).toEqual([]);
      }
    }
  });

  it("REQ-PLA-011: un contenido con otra forma no frena la exportación, y lo que no se conoce sale reservado", () => {
    expect(contenidoDe(sinReservados, INFORMES, cargados.informeRaro)).toEqual({
      bienes: [
        { bienId: "bie-raro", apoderado: R, relevamiento: R, ocupaciones: R },
        { bienId: R, enDiscrepancia: R, observaciones: [R, { texto: R }] },
        R,
      ],
      firmantes: R,
      nulo: null,
    });
  });
});

describe("la huella, que es pública, y el valor al azar", () => {
  it("REQ-PLA-003 y REQ-PLA-011: la huella que sale es la del contenido original: con los reservados se comprueba, y sin ellos no se llega ni con todos los nombres", () => {
    const { inventarioId, pedidoId } = cargados.lineas.belgrano;
    const huella = filas(sinReservados, INVENTARIOS).find((f) => f.id === inventarioId)?.huella ?? "";
    expect(huella).toMatch(/^[0-9a-f]{64}$/);
    expect(filas(sinReservados, "bienes/pedidos_de_congelamiento.csv").find((f) => f.id === pedidoId)?.huella).toBe(
      huella,
    );
    const original = inventario(conReservados, "belgrano");
    const sale = inventario(sinReservados, "belgrano");
    expect(huellaDelContenido(original)).toBe(huella);
    const { sal: _, ...conTodosLosNombres } = original;
    for (const intento of [sale, conTodosLosNombres, { ...original, sal: R }, { ...original, sal: null }]) {
      expect(huellaDelContenido(intento)).not.toBe(huella);
    }
  });

  it("REQ-PLA-003 y REQ-PLA-011: sin el valor al azar en el inventario, él y su informe salen enteros como «[reservado]», y el manifiesto lo dice; no impide probar nombres con esa huella, solo no lo facilita", () => {
    expect(inventario(sinReservados, "urquiza")).toBe(R);
    expect(informe(sinReservados, "urquiza")).toBe(R);
    // Por qué no alcanza con tapar: con ese contenido y los nombres correctos se llega a la huella, y el resto del paquete
    // deja rearmarlo. Lo resuelve el valor al azar (T1-564), que esta huella no tiene.
    const { inventarioId } = cargados.lineas.urquiza;
    const huella = filas(sinReservados, INVENTARIOS).find((f) => f.id === inventarioId)?.huella;
    expect(huellaDelContenido(inventario(conReservados, "urquiza"))).toBe(huella);
  });

  it("REQ-PLA-003 y REQ-PLA-011: si hubo un pedido sin el valor al azar, también, aunque el inventario congelado después lo lleve", () => {
    const { sal, ...sinSal } = inventario(conReservados, "san-martin");
    expect(sal).toMatch(/^[0-9a-f]{64}$/);
    const publicas = filas(sinReservados, "bienes/pedidos_de_congelamiento.csv").map((f) => f.huella);
    expect(publicas).toContain(huellaDelContenido(sinSal));
    expect(inventario(sinReservados, "san-martin")).toBe(R);
    expect(informe(sinReservados, "san-martin")).toBe(R);
  });

  it("REQ-PLA-003 y REQ-PLA-011: si la exportación no puede leer los pedidos, no sabe cuáles son y tapa todos enteros", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.base.db);
    expect(rows).toHaveLength(1);
    const lector = entorno.base.db as unknown as Kysely<object>;
    const sinValor = await leerInformesConHuellaSinSal(lector);
    const { urquiza, "san-martin": sanMartin } = cargados.lineas;
    expect([...(sinValor ?? [])].sort()).toEqual([urquiza.informeId, sanMartin.informeId].sort());
    // Con el rol de la exportación, sin permiso sobre una de las dos tablas.
    const { rows: roles } = await sql<{ rol: string }>`
      select grantee::regrole::text as rol from pg_class c, aclexplode(c.relacl)
       where c.oid = 'bienes.pedidos_de_congelamiento'::regclass and grantee::regrole::text like 'crm_exportacion%'`.execute(
      entorno.base.db,
    );
    expect(roles).toHaveLength(1);
    const rol = roles[0]?.rol ?? "";
    await entorno.base.db
      .transaction()
      .execute(async (trx) => {
        await sql`revoke select on bienes.pedidos_de_congelamiento from ${sql.id(rol)}`.execute(trx);
        await sql`set local role ${sql.id(rol)}`.execute(trx);
        expect(await leerInformesConHuellaSinSal(trx as unknown as Kysely<object>)).toBeNull();
        throw new Error("deshacer");
      })
      .catch((error: Error) => expect(error.message).toBe("deshacer"));
    const { reglas } = reservarContenidosDeBienes(null);
    const contenido = '{"bienes":[]}';
    expect(reglas["informes_conjuntos.contenido"]({ id: "inc_1", contenido })).toBe(JSON.stringify(R));
  });
});

describe("si la exportación no puede leer algo de bienes, igual termina", () => {
  /** Exporta sin los reservados mientras el rol de la exportación no tiene ese permiso, y se lo devuelve. */
  async function exportarSin(permiso: string): Promise<Paquete> {
    const { rows } = await sql<{ rol: string }>`
      select grantee::regrole::text as rol from pg_class c, aclexplode(c.relacl)
       where c.oid = 'bienes.inventarios_iniciales'::regclass and grantee::regrole::text like 'crm_exportacion%'`.execute(
      entorno.base.db,
    );
    expect(rows).toHaveLength(1);
    const rol = sql.id(rows[0]?.rol ?? "");
    await sql`revoke ${sql.raw(permiso)} from ${rol}`.execute(entorno.base.db);
    try {
      return await exportarPaquete(entorno, false);
    } finally {
      await sql`grant ${sql.raw(permiso)} to ${rol}`.execute(entorno.base.db);
    }
  }
  const sinPermiso = ({ manifiesto }: Paquete) =>
    manifiesto.esquemas.find((m) => m.esquema === "bienes")?.excluidos.tablasSinPermiso?.map((t) => t.tabla);

  it("REQ-PLA-011: sin SELECT en los inventarios, los informes salen todos enteros, y el manifiesto da el motivo y no habla de la columna que no salió", async () => {
    const paquete = await exportarSin("select on bienes.inventarios_iniciales");

    expect(sinPermiso(paquete)).toEqual(["inventarios_iniciales"]);
    expect([...paquete.archivos.keys()]).not.toContain(INVENTARIOS);
    const informes = filas(paquete, INFORMES);
    expect(informes.map((f) => f.id)).toContain(cargados.lineas.belgrano.informeId);
    for (const { contenido } of informes) expect(contenido).toBe(JSON.stringify(R));
    expect(paquete.manifiesto.contenidosTapados).toEqual([
      {
        columna: "bienes.informes_conjuntos.contenido",
        campos: ordenadas([...DEL_BIEN.seTapan, IDENTIDAD]),
        enteros: informes.map((f) => f.id).sort(),
      },
    ]);
    expect(paquete.manifiesto.notas.filter((nota) => nota.includes("excluidos.tablasSinPermiso"))).toHaveLength(1);
  }, 60_000);

  it("REQ-PLA-011: sin USAGE en el esquema, no sale ninguna tabla de bienes y el manifiesto no habla de contenidos tapados", async () => {
    const paquete = await exportarSin("usage on schema bienes");

    expect(sinPermiso(paquete)).toEqual(
      expect.arrayContaining(["informes_conjuntos", "inventarios_iniciales", "pedidos_de_congelamiento"]),
    );
    expect([...paquete.archivos.keys()].filter((a) => a.startsWith("bienes/") && a.endsWith(".csv"))).toEqual([]);
    expect(paquete.manifiesto).not.toHaveProperty("contenidosTapados");
    expect(paquete.manifiesto.notas.join()).not.toContain("contenidosTapados");
  }, 60_000);
});

describe("lo que dice el manifiesto", () => {
  it("REQ-PLA-011: qué campos se taparon, qué filas salieron enteras y de qué es la huella", () => {
    const { lineas } = cargados;
    const enteros = [lineas.urquiza, lineas["san-martin"]];
    expect(sinReservados.manifiesto.contenidosTapados).toEqual([
      {
        columna: "bienes.informes_conjuntos.contenido",
        campos: ordenadas([...DEL_BIEN.seTapan, IDENTIDAD]),
        enteros: enteros.map((l) => l.informeId).sort(),
      },
      {
        columna: "bienes.inventarios_iniciales.contenido",
        campos: ordenadas([...DEL_INVENTARIO.seTapan, IDENTIDAD]),
        enteros: enteros.map((l) => l.inventarioId).sort(),
      },
    ]);
    const notas = sinReservados.manifiesto.notas.filter((nota) => nota.includes(INVENTARIOS));
    expect(notas).toHaveLength(1);
    expect(notas[0]).toContain("contenidosTapados");
    expect(notas[0]).toMatch(/huella.*es la del contenido original.*no la del que sale/);
    expect(columnasDe(sinReservados, "bienes", "inventarios_iniciales")).toContain("huella");
  });
});

describe("un campo nuevo del contenido", () => {
  it("REQ-PLA-011: lo que guardan las rutas y lo que declara la API está todo en una de las dos listas; si aparece otro, decidí si nombra a una persona", () => {
    const { esquemas } = cargados;
    for (const [leer, listas, esquema] of [
      [informe, DEL_BIEN, esquemas.informe],
      [inventario, DEL_INVENTARIO, esquemas.inventario],
    ] as const) {
      const original = leer(conReservados, "belgrano");
      // El segundo bien tiene lo mínimo: sus nulos no son un campo.
      const completo = { ...original, bienes: original.bienes.filter((b: Contenido) => b.ocupaciones.length > 0) };
      expect(completo.bienes).toHaveLength(1);
      const todas = ordenadas([...listas.salen, ...listas.seTapan]);
      expect(ordenadas(rutasDe(completo))).toEqual(todas);
      expect(ordenadas(rutasDelEsquema(esquema))).toEqual(todas);
    }
  });
});

describe("la regla, sin la base", () => {
  const { reglas } = reservarContenidosDeBienes(new Set(["inc_sin_sal"]));
  const sale = (tabla: "informes_conjuntos" | "inventarios_iniciales", contenido: string | null, informe = "inc_1") =>
    JSON.parse(
      reglas[`${tabla}.contenido`]({
        id: tabla === "informes_conjuntos" ? informe : "bii_1",
        informe_conjunto_id: informe,
        contenido,
      }) ?? "",
    );

  it("REQ-PLA-011: ante un contenido que no es un objeto o que no es JSON sale «[reservado]» y no lanza", () => {
    for (const contenido of ['["Ana"]', '"Ana"', "3", "true", "null", "", "{Ana", null]) {
      for (const tabla of ["informes_conjuntos", "inventarios_iniciales"] as const) {
        expect(sale(tabla, contenido), `${tabla} ${contenido}`).toBe(R);
      }
    }
    // Muy anidado: no se recorre lo que no se conoce.
    const anidado = `{"bienes":${"[".repeat(200_000)}${"]".repeat(200_000)}}`;
    expect(sale("informes_conjuntos", anidado)).toEqual({ bienes: [R] });
  });

  it("REQ-PLA-011: la identidad del ocupante, que el tipo admite y hoy no se guarda, se tapa", () => {
    const contenido = JSON.stringify({ bienes: [{ ocupaciones: [{ id: "ocu_1", identidad: "Ana", detalle: null }] }] });
    for (const tabla of ["informes_conjuntos", "inventarios_iniciales"] as const) {
      expect(sale(tabla, contenido)).toEqual({
        bienes: [{ ocupaciones: [{ id: "ocu_1", identidad: R, detalle: null }] }],
      });
    }
  });

  it("REQ-PLA-011: un campo que no se conoce se tapa, también con el nombre de algo heredado", () => {
    expect(sale("informes_conjuntos", '{"constructor":"Ana","__proto__":{"x":"Ana"},"sal":"Ana","bienes":[]}')).toEqual(
      JSON.parse(`{"constructor":"${R}","__proto__":"${R}","sal":"${R}","bienes":[]}`),
    );
  });

  it("REQ-PLA-003 y REQ-PLA-011: con una huella sin el valor al azar en su línea, o sin saber de qué informe es, sale entero", () => {
    const contenido = '{"bienes":[]}';
    expect(sale("inventarios_iniciales", contenido)).toEqual({ bienes: [] });
    for (const tabla of ["informes_conjuntos", "inventarios_iniciales"] as const) {
      expect(sale(tabla, contenido, "inc_sin_sal")).toBe(R);
      expect(sale(tabla, contenido, "")).toBe(R);
    }
  });
});
