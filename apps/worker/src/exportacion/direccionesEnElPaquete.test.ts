// La dirección de cada sistema suscripto en la exportación completa (T1-562; REQ-PLA-011 y REQ-PLA-004; Ley 25.326, arts. 4
// y 9; técnico 9.2.6), contra PostgreSQL y S3 reales (ADR 0006): lee `crm_exportacion` y escribe el pedido `crm_app`. Cada
// parte de la dirección que puede ser una clave lleva un valor único y se busca en todos los archivos de los dos paquetes.
// Las suscripciones las siembra la dueña de la base: ninguna ruta las da de alta y `crm_app` no escribe en esa tabla.
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, exportarEsquemaCompleto, type Kysely, sql, verificarExportacion } from "@crm/db";
import { NOTA_DE_LOS_CAMBIOS_DEL_SUCESO } from "@crm/sucesos/contratos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CREDENCIALES_POR_ESQUEMA,
  crearTrabajoDeExportacionCompleta,
  type ManifiestoDelPaquete,
} from "./exportacionCompleta.ts";
import {
  abrirPaquete,
  archivosDe,
  type EntornoDeExportacion,
  filaDelPedido,
  leerCsv,
  logDePrueba,
  pedidoAprobado,
  prepararEntornoDeExportacion,
} from "./pruebas.test-utils.ts";

const ILEGIBLE = "[no se puede leer]";
const unico = (que: string) => `${que}${randomUUID().replaceAll("-", "")}`;

/** Un valor único en cada lugar de la dirección donde puede haber una clave. */
const SECRETOS = {
  usuario: unico("usuario"),
  clave: unico("clave"),
  camino: unico("camino"),
  consulta: unico("consulta"),
  fragmento: unico("fragmento"),
  ilegible: unico("ilegible"),
  opaca: unico("opaca"),
  cortada: unico("cortada"),
};
const s = SECRETOS;
const SERVIDOR = `${unico("servidor")}.example`;

/** Lo que está guardado y lo que tiene que salir. */
const DIRECCIONES: Record<string, { guardada: string; sale: string }> = {
  completa: {
    guardada: `https://${s.usuario}:${s.clave}@${SERVIDOR}:8443/avisos/${s.camino}?token=${s.consulta}#${s.fragmento}`,
    sale: `https://${SERVIDOR}:8443`,
  },
  "sin puerto": { guardada: `https://${SERVIDOR}/${s.camino}`, sale: `https://${SERVIDOR}` },
  "IPv6 con puerto": { guardada: `https://[2001:db8::1]:8443/${s.camino}`, sale: "https://[2001:db8::1]:8443" },
  "servidor con acentos": { guardada: `https://ñandú.example/?t=${s.consulta}`, sale: "https://xn--and-6ma2c.example" },
  "otro protocolo": {
    guardada: `amqps://${s.usuario}:${s.clave}@${SERVIDOR}:5671/x`,
    sale: `amqps://${SERVIDOR}:5671`,
  },
  ilegible: { guardada: `https://${s.usuario}:${s.ilegible}@servidor con espacios/`, sale: ILEGIBLE },
  vacía: { guardada: "", sale: ILEGIBLE },
  "sin servidor": { guardada: `mailto:${s.opaca}@example.com`, sale: ILEGIBLE },
  // `new URL` lee el servidor `cortada…` y el puerto 12: lo que sigue a la barra tiene la @ del servidor de verdad.
  "clave con una barra": { guardada: `https://${s.cortada}:12/ab@${SERVIDOR}/`, sale: ILEGIBLE },
};

type Paquete = { carpeta: string; manifiesto: ManifiestoDelPaquete; archivos: Map<string, Buffer> };

let entorno: EntornoDeExportacion;
const paquetes = new Map<boolean, Paquete>();
const ids = new Map<string, string>();

async function leerArchivos(carpeta: string) {
  const archivos = new Map<string, Buffer>();
  for (const archivo of await archivosDe(carpeta)) archivos.set(archivo, await readFile(path.join(carpeta, archivo)));
  return archivos;
}

async function exportar(incluyeReservados: boolean): Promise<Paquete> {
  const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados });
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
  });
  await trabajo.manejar(
    { pedidoId },
    {
      trabajoId: randomUUID(),
      db: entorno.base.dbApp as unknown as Kysely<object>,
      log: logDePrueba().log,
      senal: new AbortController().signal,
      intento: 1,
      ultimoIntento: true,
      apagando: () => false,
    },
  );
  const { estado, clave, version } = await filaDelPedido(entorno.base, pedidoId);
  expect(estado).toBe("listo");
  const carpeta = await abrirPaquete(entorno, clave ?? "", version ?? "");
  const archivos = await leerArchivos(carpeta);
  return { carpeta, manifiesto: JSON.parse(archivos.get("manifiesto.json")?.toString("utf8") ?? ""), archivos };
}

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
  for (const [caso, { guardada }] of Object.entries(DIRECCIONES)) {
    const id = `sus_${randomUUID()}`;
    ids.set(caso, id);
    await sql`insert into eventos.suscripciones (id, nombre, url, secreto, tipos)
              values (${id}, ${caso}, ${guardada}, 'no-sale', ${["sucesos.*"]})`.execute(entorno.base.db);
  }
  for (const incluyeReservados of [true, false]) paquetes.set(incluyeReservados, await exportar(incluyeReservados));
}, 180_000);

afterAll(async () => {
  for (const { carpeta } of paquetes.values()) await rm(path.dirname(carpeta), { recursive: true, force: true });
  await entorno?.cerrar();
});

/** El valor tal cual, en hexadecimal o en base64, empiece donde empiece; sin mirar mayúsculas: el servidor se pasa a minúsculas. */
function lleva(contenido: Buffer, valor: string): boolean {
  const bytes = Buffer.from(valor);
  const enBase64 = [0, 1, 2].map((corrido) => {
    const texto = Buffer.concat([Buffer.alloc(corrido), bytes])
      .toString("base64")
      .replace(/=+$/, "");
    return texto.slice(corrido === 0 ? 0 : corrido + 1, -1);
  });
  const enMinusculas = contenido.toString("latin1").toLowerCase();
  return [valor, bytes.toString("hex"), ...enBase64].some((forma) => enMinusculas.includes(forma.toLowerCase()));
}

const archivosCon = (archivos: Map<string, Buffer>, valor: string) =>
  [...archivos].filter(([, contenido]) => lleva(contenido, valor)).map(([archivo]) => archivo);

/** `url` de cada suscripción exportada, por id. */
function urls(archivos: Map<string, Buffer>, archivo: string) {
  const [encabezado = [], ...filas] = leerCsv(archivos.get(archivo)?.toString("utf8") ?? "");
  const [id, url] = [encabezado.indexOf("id"), encabezado.indexOf("url")];
  return new Map(filas.map((fila) => [fila[id], fila[url]]));
}

describe.each([
  { modo: "con los reservados", incluyeReservados: true },
  { modo: "sin los reservados", incluyeReservados: false },
])("la dirección de una suscripción, $modo (T1-562)", ({ incluyeReservados }) => {
  const paquete = () => paquetes.get(incluyeReservados) as Paquete;

  it("REQ-PLA-011: ni el usuario, ni la clave, ni el camino, ni la consulta, ni el fragmento están en ningún archivo", () => {
    expect(paquete().manifiesto.incluyeReservados).toBe(incluyeReservados);
    for (const [parte, valor] of Object.entries(SECRETOS)) {
      expect(archivosCon(paquete().archivos, valor), parte).toEqual([]);
    }
    // La misma búsqueda encuentra lo que sí sale.
    expect(archivosCon(paquete().archivos, SERVIDOR)).toEqual(["eventos/suscripciones.csv"]);
  });

  it("REQ-PLA-011: quedan el protocolo, el servidor y el puerto, y una que no se puede leer no corta la exportación", () => {
    const exportadas = urls(paquete().archivos, "eventos/suscripciones.csv");
    expect(Object.fromEntries(Object.keys(DIRECCIONES).map((caso) => [caso, exportadas.get(ids.get(caso))]))).toEqual(
      Object.fromEntries(Object.entries(DIRECCIONES).map(([caso, { sale }]) => [caso, sale])),
    );
  });

  it("REQ-PLA-011: las huellas son las del archivo recortado y el esquema dice si lleva los reservados", async () => {
    const { carpeta, manifiesto, archivos } = paquete();
    expect(await verificarExportacion(path.join(carpeta, "eventos"))).toEqual({
      valida: true,
      alterados: [],
      faltantes: [],
    });
    const contenido = archivos.get("eventos/suscripciones.csv") ?? Buffer.alloc(0);
    expect(manifiesto.archivos.find((a) => a.ruta === "eventos/suscripciones.csv")).toEqual({
      ruta: "eventos/suscripciones.csv",
      bytes: contenido.length,
      sha256: createHash("sha256").update(contenido).digest("hex"),
    });
    const deEventos = manifiesto.esquemas.find((m) => m.esquema === "eventos");
    expect(deEventos?.incluyeReservados).toBe(incluyeReservados);
    expect(deEventos?.tablas.find((t) => t.tabla === "suscripciones")?.filas).toBe(Object.keys(DIRECCIONES).length);
    expect(deEventos?.excluidos.credenciales).toEqual(["suscripciones.secreto"]);
  });

  it("REQ-PLA-011: el manifiesto dice que la dirección sale recortada y cómo se leen los cambios de un suceso", () => {
    const { notas } = paquete().manifiesto;
    // El texto es el de @crm/sucesos/contratos: si allá se corrige, acá cambia solo.
    expect(notas).toContain(NOTA_DE_LOS_CAMBIOS_DEL_SUCESO);
    const deLaDireccion = notas.filter((nota) => nota.includes("eventos/suscripciones.csv"));
    expect(deLaDireccion).toHaveLength(1);
    for (const parte of ["protocolo", "servidor", "puerto", "usuario", "clave", "camino", "consulta", ILEGIBLE]) {
      expect(deLaDireccion[0]).toContain(parte);
    }
  });

  it("REQ-PLA-011: control: sin el recorte, la misma búsqueda encuentra cada parte de la dirección", async () => {
    const pool = crearPool({ url: entorno.base.urlExportacion, max: 1 });
    const temporal = await mkdtemp(path.join(tmpdir(), "crm-t1-562-"));
    try {
      await exportarEsquemaCompleto(crearDb<object>(pool), {
        esquema: "eventos",
        destino: path.join(temporal, "eventos"),
        incluirReservados: incluyeReservados,
        credenciales: CREDENCIALES_POR_ESQUEMA.eventos ?? [],
      });
      const archivos = await leerArchivos(temporal);
      for (const [parte, valor] of Object.entries(SECRETOS)) {
        expect(archivosCon(archivos, valor), parte).toEqual(["eventos/suscripciones.csv"]);
      }
    } finally {
      await pool.end();
      await rm(temporal, { recursive: true, force: true });
    }
  });
});
