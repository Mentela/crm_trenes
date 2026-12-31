// La huella del inventario de inicio es pública (acta, auditoría, evento) y su contenido lleva textos que pueden nombrar a
// una persona y el motivo de cada omisión. Sin un valor al azar adentro, quien la tiene prueba textos hasta acertar (T1-611;
// REQ-RED-022; Ley 25.326, arts. 4 y 9). Todo por las rutas y con `crm_app`.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { crearDb, exportarEsquemaCompleto } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmarActa, descartarActa, registrarActa } from "../aplicacion/actaDeTdP.ts";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import type { ContenidoRecibido } from "../contratos.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const NOMBRE_VIEJO = "Parada de Juan Pérez";
const MOTIVO = "Nombraba a un vecino";
const PDF = new Uint8Array(Buffer.from("%PDF-1.7\nActa\n%%EOF\n"));

const guardados = new Map<string, { version: string; huella: string; tamano: number }>();
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const archivo = { clave, version: "1", huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, archivo);
    return archivo;
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;

let e: Entorno;
const acta = (linea: string, mas: object = {}) => ({
  linea,
  fechaDelActa: HOY,
  referenciaDelActa: `Acta ${linea}`,
  archivo: { tipo: "application/pdf", contenido: Buffer.from(PDF).toString("base64") },
  ...mas,
});
const confirmar = (actaId: string) => e.pedir("POST", USUARIOS.otroConcesionario, `${ACTAS}/${actaId}/confirmacion`);
const descartar = (actaId: string) => e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Otra vez" });
const filaDe = async (actaId: string) =>
  (await e.base.pool.query("select * from red_ferroviaria.actas_de_tdp where id = $1", [actaId])).rows[0];
const contenidoDe = async (linea: string) =>
  (await inventarioDeInicio(crearDb(e.base.poolApp), { linea }))?.contenido as ContenidoRecibido;

/** El valor, entero o cortado como lo cita PostgreSQL, en hexadecimal o en base 64. */
const lleva = (texto: string, sal: string) => {
  const base64 = Buffer.from(sal, "hex").toString("base64");
  return [sal.slice(0, 24), sal.slice(-24), base64.slice(0, 24)].some((forma) => texto.includes(forma));
};

/** Una línea con una estación que se llamaba como una persona, y la omisión de ese nombre. */
async function preparar(linea: string, ramal: string) {
  await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
  await e.escribir(
    `${CARGA}/listados-de-ramales`,
    importacion(
      linea,
      `${linea}.csv`,
      `pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion\n21;1;${ramal};;1,000;9,000;8,000;;;en operación\n`,
    ),
  );
  const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
    ...{ linea, estaciones: [estacion(NOMBRE_VIEJO, 5, ramal.toLowerCase())] },
  });
  await e.escribir("/red/correcciones/nombres", {
    ...{ de: "estacion", id: estaciones[0].estacionId, nombre: "Yuquerí", motivo: "Mal escrito" },
  });
  const { correcciones } = await e.leer(`${ACTAS}/textos-corregidos?linea=${linea}&fechaDelActa=${HOY}`);
  return [{ correccionId: correcciones[0].correccionId, campo: "nombre", motivo: MOTIVO }];
}

beforeAll(async () => {
  e = await crearEntorno({ almacen, actaDeBienes: async () => null });
});
afterAll(() => e?.cerrar());

describe("la huella del acta no deja probar textos", () => {
  let descartada: Record<string, string>;
  let confirmada: Record<string, string>;
  let contenido: ContenidoRecibido;
  let omisiones: { correccionId: string; campo: string; motivo: string }[];
  /** Todo lo que respondió la API sobre las actas, a cada quien. */
  const respuestas: string[] = [];

  beforeAll(async () => {
    omisiones = await preparar("urquiza", "UC");
    const mirar = async (id: string) => {
      for (const quien of [USUARIOS.concesionario, USUARIOS.otroConcesionario, USUARIOS.operador, USUARIOS.cnrt]) {
        for (const url of [ACTAS, `${ACTAS}/${id}`, `${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`]) {
          respuestas.push((await e.pedir("GET", quien, url)).body);
        }
      }
    };
    // La primera no omite el nombre: contra su huella se podría confirmar cuál es el que omite la segunda.
    const primera = await e.pedir("POST", USUARIOS.concesionario, ACTAS, acta("urquiza"));
    await mirar(primera.json().actaId);
    respuestas.push(JSON.stringify(await descartar(primera.json().actaId)));
    descartada = await filaDe(primera.json().actaId);
    const segunda = await e.pedir("POST", USUARIOS.concesionario, ACTAS, acta("urquiza", { omisiones }));
    const id = segunda.json().actaId;
    await mirar(id);
    expect((await e.leer(`${ACTAS}/${id}`)).seCongela.cambioLaRed).toBe(false);
    respuestas.push(primera.body, segunda.body, (await confirmar(id)).body);
    await mirar(id);
    confirmada = await filaDe(id);
    contenido = await contenidoDe("urquiza");
  });

  it("REQ-RED-022: cada registro lleva su valor al azar, y la confirmación congela con el guardado", async () => {
    for (const { sal } of [descartada, confirmada]) expect(sal).toMatch(/^[0-9a-f]{64}$/);
    expect(descartada.sal).not.toBe(confirmada.sal);
    expect(contenido.sal).toBe(confirmada.sal);
    expect(confirmada.estado).toBe("confirmada");
    expect(huellaDeContenido(contenido)).toBe(confirmada.huella_del_inventario);
    // La red no cambió entre las dos: la huella de lo demás es otra solo por el valor.
    expect(descartada.huella_del_resto).not.toBe(confirmada.huella_del_resto);
  });

  it("REQ-RED-022: con el motivo y el nombre correctos, sin el valor no se llega a ninguna huella; con él, a las dos", () => {
    const { sal: _, ...sinSal } = contenido;
    expect(huellaDeContenido(sinSal)).not.toBe(confirmada.huella_del_inventario);
    const conElNombre = (con: object) => {
      const [estacionCongelada] = contenido.estaciones;
      const [correccion] = estacionCongelada?.correcciones ?? [];
      const correcciones = [{ ...correccion, anterior: NOMBRE_VIEJO }];
      return huellaDeContenido({
        ...{ ...con, textosOmitidos: [], estaciones: [{ ...estacionCongelada, correcciones }] },
      });
    };
    expect(conElNombre(sinSal)).not.toBe(descartada.huella_del_inventario);
    // El de la confirmada no sirve para la descartada.
    expect(conElNombre(contenido)).not.toBe(descartada.huella_del_inventario);
    expect(conElNombre({ ...contenido, sal: descartada.sal })).toBe(descartada.huella_del_inventario);
  });

  it("REQ-RED-022: el valor está solo en el acta y en lo congelado: ni en una respuesta, ni en la auditoría, ni en un evento, ni en el log", async () => {
    const { rows: tablas } = await e.base.pool.query<{ esquema: string; tabla: string }>(
      `select table_schema as esquema, table_name as tabla from information_schema.tables
        where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`,
    );
    expect(tablas.length).toBeGreaterThan(20);
    const donde = new Set<string>();
    for (const { esquema, tabla } of tablas) {
      const { rows } = await e.base.pool.query(`select to_jsonb(t) as fila from "${esquema}"."${tabla}" t`);
      for (const [columna, valor] of rows.flatMap((r) => Object.entries(r.fila))) {
        for (const { sal } of [descartada, confirmada]) {
          if (lleva(JSON.stringify(valor), sal as string)) donde.add(`${esquema}.${tabla}.${columna}`);
        }
      }
    }
    expect([...donde].sort()).toEqual([
      "red_ferroviaria.actas_de_tdp.sal",
      "red_ferroviaria.inventarios_de_inicio.contenido",
    ]);
    const fuera = respuestas.join() + e.log.join();
    expect(respuestas.length).toBeGreaterThan(30);
    for (const { sal } of [descartada, confirmada]) expect(lleva(fuera, sal as string)).toBe(false);
    expect(JSON.stringify(e.app.swagger())).not.toMatch(/"sal"/);
  });

  it("REQ-PLA-011: la exportación sin los datos reservados no lleva el valor; con ellos, sí", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-red-huella-"));
    const conElValor = async (carpeta: string, incluirReservados: boolean) => {
      const archivos: string[] = [];
      for (const esquema of ["red_ferroviaria", "auditoria", "eventos"]) {
        const donde = path.join(destino, carpeta, esquema);
        await exportarEsquemaCompleto(e.base.db as never, {
          ...{ esquema, destino: donde, formato: "json", incluirReservados },
        });
        for (const a of await readdir(donde)) {
          if (lleva(await readFile(path.join(donde, a), "utf8"), confirmada.sal as string)) archivos.push(a);
        }
      }
      return archivos.sort();
    };
    try {
      expect(await conElValor("sin", false)).toEqual([]);
      expect(await conElValor("con", true)).toEqual(["actas_de_tdp.json", "inventarios_de_inicio.json"]);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});

describe("lo que exige la base", () => {
  it("REQ-RED-022: el valor no cambia después de registrar, un acta de este formato lo lleva siempre y se confirma con el inventario que lo tiene", async () => {
    await preparar("belgrano", "C");
    const { actaId } = await e.escribir(ACTAS, acta("belgrano"));
    const descartarCon = (sal: string) =>
      e.base.pool.query(
        `update red_ferroviaria.actas_de_tdp set sal = ${sal}, estado = 'descartada', respondida_por = 'usuario:x',
                respondida_en = now(), motivo_del_descarte = 'No' where id = $1`,
        [actaId],
      );
    await expect(descartarCon("null")).rejects.toMatchObject({ code: "23001" });
    await expect(descartarCon(`'${"a".repeat(64)}'`)).rejects.toMatchObject({ code: "23001" });
    const copiar = (formato: number, sal: string) =>
      e.base.pool.query(
        `insert into red_ferroviaria.actas_de_tdp (linea, fecha_del_acta, referencia_del_acta, archivo_clave, archivo_version,
                archivo_huella, archivo_tamano, huella_del_inventario, huella_del_resto, registrada_por, formato, sal)
         select 'mitre', fecha_del_acta, referencia_del_acta, archivo_clave || '.copia', archivo_version, archivo_huella,
                archivo_tamano, huella_del_inventario, huella_del_resto, registrada_por, $2, ${sal}
           from red_ferroviaria.actas_de_tdp where id = $1`,
        [actaId, formato],
      );
    const constraint = "actas_de_tdp_sal_segun_el_formato";
    await expect(copiar(2, "null")).rejects.toMatchObject({ constraint });
    await expect(copiar(1, `'${"a".repeat(64)}'`)).rejects.toMatchObject({ constraint });
    await expect(copiar(2, "'corta'")).rejects.toMatchObject({ code: "23514" });

    const { huella_del_inventario: huella } = await filaDe(actaId);
    const conexion = await e.base.poolApp.connect();
    try {
      await conexion.query("begin");
      const { rows } = await conexion.query(
        `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
         values ('belgrano', $1, 'Acta belgrano', '{"formato": 2, "elementos": []}', $2, 'usuario:otra') returning id`,
        [HOY, huella],
      );
      const sinElValor = conexion.query(
        `update red_ferroviaria.actas_de_tdp set estado = 'confirmada', respondida_por = 'usuario:otra',
                respondida_en = now(), inventario_id = $2 where id = $1`,
        [actaId, rows[0].id],
      );
      await expect(sinElValor).rejects.toMatchObject({ code: "23514" });
    } finally {
      await conexion.query("rollback");
      conexion.release();
    }
    await descartar(actaId);
  });

  it.each([
    { tabla: "actas_de_tdp", al: "registrar" },
    { tabla: "actas_de_tdp", al: "descartar" },
    { tabla: "inventarios_de_inicio", al: "confirmar" },
  ])(
    "REQ-RED-022: si la base rechaza la fila de $tabla al $al, el error que va al log no la cita, y la respuesta tampoco",
    async ({ tabla, al }) => {
      const deps = {
        ...{ db: crearDb(e.base.poolApp) as never, almacen, actaDeBienes: async () => null },
        ...{ empresaConcesionaria: "concesionaria", reloj: { ahora: () => new Date(`${HOY}T18:00:00Z`) } },
      };
      const abierta: string = al === "registrar" ? "" : (await e.escribir(ACTAS, acta("belgrano"))).actaId;
      const nueva = { ...acta("belgrano"), archivo: { tipo: "application/pdf", contenido: PDF } };
      const [porLaRuta, directo] = {
        registrar: [
          () => e.pedir("POST", USUARIOS.concesionario, ACTAS, acta("belgrano")),
          () => registrarActa(deps, USUARIOS.concesionario, nueva),
        ],
        descartar: [
          () => e.pedir("POST", USUARIOS.concesionario, `${ACTAS}/${abierta}/descarte`, { motivo: "No" }),
          () => descartarActa(deps, USUARIOS.concesionario, abierta, { motivo: "No" }),
        ],
        confirmar: [() => confirmar(abierta), () => confirmarActa(deps, USUARIOS.otroConcesionario, abierta)],
      }[al] as [() => ReturnType<Entorno["pedir"]>, () => Promise<unknown>];
      const regla = al === "descartar" ? "estado <> 'descartada'" : "linea <> 'belgrano'";
      await e.base.pool.query(
        `alter table red_ferroviaria.${tabla} add constraint de_prueba check (${regla}) not valid`,
      );
      try {
        const r = await porLaRuta();
        expect(r.statusCode).toBe(500);
        // El que escribe `apps/api` en el log, con todos sus campos.
        const error = await directo().catch((motivo: unknown) => motivo);
        const escrito = inspect(error, { depth: 5 }) + r.body;
        // Sigue diciendo qué falló.
        expect(error).toMatchObject({ code: "23514", constraint: "de_prueba", table: tabla });
        expect(escrito).not.toMatch(/Failing row|[0-9a-f]{40}/);
        if (abierta) expect(lleva(escrito, (await filaDe(abierta)).sal)).toBe(false);
      } finally {
        await e.base.pool.query(`alter table red_ferroviaria.${tabla} drop constraint de_prueba`);
        if (abierta) await descartar(abierta);
      }
    },
  );

  it("REQ-RED-022: si la base cita el valor en el contexto del error (`where`), tampoco sale", async () => {
    const deps = {
      ...{ db: crearDb(e.base.poolApp) as never, almacen, actaDeBienes: async () => null },
      ...{ empresaConcesionaria: "concesionaria", reloj: { ahora: () => new Date(`${HOY}T18:00:00Z`) } },
    };
    const sql = `insert into red_ferroviaria.actas_de_tdp (linea, sal) values ('belgrano', '${"a".repeat(64)}')`;
    // Un JSON mal formado con el valor adentro: PostgreSQL cita en `where` el texto cerca de la falla.
    await e.base.pool.query(
      `create function red_ferroviaria.de_prueba() returns trigger language plpgsql as
         $$ begin perform (new.sal || ' x')::json; return new; end $$;
       create trigger a_de_prueba before insert on red_ferroviaria.actas_de_tdp
         for each row execute function red_ferroviaria.de_prueba()`,
    );
    try {
      const sinCuidar = await e.base.pool.query(sql).catch((motivo: unknown) => motivo);
      expect(sinCuidar).toMatchObject({ code: "22P02", where: expect.stringContaining("a".repeat(24)) });
      const nueva = { ...acta("belgrano"), archivo: { tipo: "application/pdf", contenido: PDF } };
      const error = await registrarActa(deps, USUARIOS.concesionario, nueva).catch((motivo: unknown) => motivo);
      expect(error).toMatchObject({ code: "22P02", where: undefined, detail: undefined });
      expect(inspect(error, { depth: 5 })).not.toMatch(/[0-9a-f]{24}/);
    } finally {
      await e.base.pool.query("drop function red_ferroviaria.de_prueba() cascade");
    }
  });

  it("REQ-RED-022: congelar sin pasar por un acta registrada también lleva un valor al azar", async () => {
    const inventario = await registrarActaDeTdP(
      e.base.db,
      { linea: "belgrano", fechaDeTdP: HOY, acta: "Acta directa" },
      { actor: "usuario:u-1" },
      { ahora: () => new Date(`${HOY}T18:00:00Z`) },
    );
    const contenido = await contenidoDe("belgrano");
    expect(contenido.sal).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeContenido(contenido)).toBe(inventario.huella);
  });
});
