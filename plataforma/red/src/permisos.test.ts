// Permisos de crm_app sobre el esquema red (ADR 0011; ADR 0009 §1; T1-230, T1-378, T1-401, T1-528 y T1-613), con la base
// migrada como crm_migrador (`base.migrar()`), la red sembrada con la credencial dueña (`base.db`) y leída y escrita como crm_app
// (`base.dbApp`). La API atiende como crm_app: lee la red igual que la dueña y la escribe solo con lo que usan las
// funciones de escritura.ts que montan las rutas de red-ferroviaria (T1-379 y T1-382): agregar filas, poner la baja a
// una versión, corregir el nombre de una línea, un ramal o una estación, liberar el de una estación y marcar un km mal
// cargado. No agrega una versión ya cerrada, no pisa otra cosa, no borra, no vacía, no toca la calibración (la ponen los triggers, con los derechos de su dueño) y no tiene en
// el esquema nada más que USAGE.
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cambiarKmDeEstacion,
  darDeAltaLinea,
  darDeAltaRamal,
  darDeBajaEje,
  darDeBajaEstacion,
  darDeBajaPuntoFijo,
  registrarEje,
  registrarEstacion,
  registrarPuntoFijo,
} from "./escritura.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import {
  type EjeDePrueba,
  type EsquemaDePrueba,
  ejeGeodesico,
  FECHA,
  posicionGeodesica,
  sembrarRamal,
  VIGENTE_DESDE,
} from "./pruebas.test-utils.ts";
import { coordenadaAKm, exigirRamal, kmACoordenada, tramoEntre } from "./ubicacion.ts";

/** Las tablas de la red: crm_app las lee. */
const TABLAS = [
  "lineas",
  "ramales",
  "ejes",
  "puntos_fijos",
  "calibracion",
  "estaciones",
  "km_de_estaciones",
  "versiones_de_km_de_estaciones",
] as const;

/** Las vistas entre las anteriores: el km de las estaciones sin las versiones mal cargadas (T1-613). */
const VISTAS: readonly string[] = ["km_de_estaciones"];

/** Una columna de cada tabla que crm_app no puede cambiar, para armar un `update` que no cambie nada. */
const COLUMNA: Record<(typeof TABLAS)[number], string> = {
  lineas: "codigo",
  ramales: "linea",
  ejes: "ramal",
  puntos_fijos: "km",
  calibracion: "fraccion",
  estaciones: "ramal",
  km_de_estaciones: "km",
  versiones_de_km_de_estaciones: "km",
};

/** Las tablas donde crm_app agrega filas con cualquier columna; lo único que cambia en ellas es el nombre y si se liberó. */
const DE_ALTA_ENTERA = ["lineas", "ramales", "estaciones"] as const;

/** Las tablas por versiones: crm_app agrega versiones abiertas y solo cambia la baja (y, en la del km, la marca de mal cargado). */
const VERSIONADAS = ["ejes", "puntos_fijos", "km_de_estaciones", "versiones_de_km_de_estaciones"] as const;

let base: BaseDePrueba<EsquemaDePrueba>;
let duena: Kysely<EsquemaDePrueba>;
let app: Kysely<EsquemaDePrueba>;
let eje: EjeDePrueba;

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaDePrueba>();
  await base.migrar([fuenteDeMigracionesRed]);
  duena = base.db;
  app = base.dbApp;
  await duena.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: "prueba", nombre: "Línea de prueba" }));
  eje = await ejeGeodesico(duena, { lon: -60, lat: -32 }, [
    { azimut: 0, largoKm: 6 },
    { azimut: 30, largoKm: 4 },
  ]);
  await sembrarRamal(duena, { id: "prueba-app", eje, kmInicial: 100 });
  await duena.transaction().execute(async (trx) => {
    await registrarEstacion(trx, { ramal: "prueba-app", nombre: "Dos", km: 102, vigenteDesde: VIGENTE_DESDE });
    await registrarEstacion(trx, { ramal: "prueba-app", nombre: "Siete", km: 107, vigenteDesde: VIGENTE_DESDE });
  });
});

afterAll(async () => {
  await base?.cerrar();
});

/** Código de error de PostgreSQL de una promesa que debe fallar. */
async function codigoDe(promesa: Promise<unknown>): Promise<string | undefined> {
  const error = await promesa.then(
    () => undefined,
    (e: unknown) => e,
  );
  return (error as { code?: string } | undefined)?.code;
}

describe("crm_app lee la red", () => {
  it("REQ-PLA-007: como crm_app, exigirRamal encuentra el ramal y rechaza uno inexistente igual que la dueña", async () => {
    await expect(exigirRamal(app, "prueba-app")).resolves.toBeUndefined();
    await expect(exigirRamal(app, "no-existe")).rejects.toMatchObject({ codigo: "no-encontrado" });
    await expect(exigirRamal(duena, "no-existe")).rejects.toMatchObject({ codigo: "no-encontrado" });
  });

  it("REQ-PLA-007: como crm_app, kmACoordenada da las mismas coordenadas WGS84 y POSGAR 07 que con la dueña", async () => {
    // Lee ejes, puntos_fijos y calibracion, y llama a red.faja_posgar07 y a PostGIS (EXECUTE de PUBLIC).
    const consulta = { ramal: "prueba-app", km: 104.25, fecha: FECHA };
    const comoApp = await kmACoordenada(app, consulta);
    expect(comoApp).toMatchObject({ sinEje: false, posgar07: { faja: 5, epsg: 5347 } });
    expect(comoApp).toEqual(await kmACoordenada(duena, consulta));
  });

  it("REQ-PLA-007: como crm_app, coordenadaAKm da el mismo km y desvío que con la dueña", async () => {
    const coordenada = { wgs84: await posicionGeodesica(duena, eje, 7.5) };
    const consulta = { ramal: "prueba-app", coordenada, fecha: FECHA };
    const comoApp = await coordenadaAKm(app, consulta);
    expect(comoApp.km).toBeCloseTo(107.5, 2);
    expect(comoApp).toEqual(await coordenadaAKm(duena, consulta));
  });

  it("REQ-PLA-007: como crm_app, tramoEntre da la misma geometría, longitud y estaciones que con la dueña", async () => {
    const consulta = { ramal: "prueba-app", kmDesde: 101, kmHasta: 108, fecha: FECHA };
    const comoApp = await tramoEntre(app, consulta);
    expect(comoApp.estaciones.map((e) => e.nombre)).toEqual(["Dos", "Siete"]);
    expect(comoApp.geometria).not.toBeNull();
    expect(comoApp).toEqual(await tramoEntre(duena, consulta));
  });
});

describe("crm_app escribe la red con las funciones de escritura.ts", () => {
  // Cada caso de uso de red-ferroviaria llama a estas funciones dentro de su transacción, que es de crm_app.
  const comoApp = <T>(trabajo: Parameters<typeof enTransaccion<EsquemaDePrueba, T>>[1]) => enTransaccion(app, trabajo);

  /** Ramal nuevo de la línea de prueba, dado de alta como crm_app. */
  const altaDeRamal = (id: string) =>
    comoApp((trx) => darDeAltaRamal(trx, { id, linea: "prueba", nombre: `Ramal ${id}` }));

  /** Vigencias de una tabla por versiones en un ramal, leídas con la dueña. */
  async function vigencias(tabla: (typeof VERSIONADAS)[number], ramal: string) {
    const { rows } = await sql<{ desde: string; hasta: string | null }>`
      select vigente_desde::text as desde, vigente_hasta::text as hasta
        from ${sql.table(`red.${tabla}`)} where ramal = ${ramal} order by vigente_desde, id`.execute(duena);
    return rows.map((f) => [f.desde, f.hasta]);
  }

  /** Cuántos puntos fijos calibran cada versión del eje de un ramal, en orden de vigencia. */
  async function calibrados(ramal: string) {
    const { rows } = await sql<{ puntos: number }>`
      select count(c.punto_fijo)::int as puntos
        from red.ejes e left join red.calibracion c on c.eje = e.id
       where e.ramal = ${ramal} group by e.id, e.vigente_desde order by e.vigente_desde`.execute(duena);
    return rows.map((f) => f.puntos);
  }

  it("REQ-PLA-007: como crm_app, darDeAltaLinea y darDeAltaRamal cargan la línea y su ramal", async () => {
    await comoApp(async (trx) => {
      await darDeAltaLinea(trx, { codigo: "linea-app", nombre: "Línea de la aplicación" });
      await darDeAltaRamal(trx, { id: "ramal-app", linea: "linea-app", nombre: "Ramal de la aplicación" });
    });
    const { rows } = await sql`
      select r.id, l.nombre as linea from red.ramales r join red.lineas l on l.codigo = r.linea
       where l.codigo = 'linea-app'`.execute(duena);
    expect(rows).toEqual([{ id: "ramal-app", linea: "Línea de la aplicación" }]);
  });

  it("REQ-PLA-007: como crm_app, registrarEje y registrarPuntoFijo georreferencian el ramal y los triggers lo calibran", async () => {
    await altaDeRamal("app-eje");
    const [inicio, fin] = [eje.vertices[0], eje.vertices.at(-1)] as [[number, number], [number, number]];
    await comoApp(async (trx) => {
      // El primer punto fijo va antes que el eje: así insertan en `calibracion` los dos triggers, calibrar_eje
      // y calibrar_punto_fijo.
      await registrarPuntoFijo(trx, {
        ramal: "app-eje",
        km: 0,
        ubicacion: { wgs84: { lon: inicio[0], lat: inicio[1] } },
        vigenteDesde: VIGENTE_DESDE,
      });
      await registrarEje(trx, { ramal: "app-eje", vertices: eje.vertices, vigenteDesde: VIGENTE_DESDE });
      await registrarPuntoFijo(trx, {
        ramal: "app-eje",
        km: 10,
        ubicacion: { wgs84: { lon: fin[0], lat: fin[1] } },
        vigenteDesde: VIGENTE_DESDE,
      });
    });
    expect(await calibrados("app-eje")).toEqual([2]);
    const ubicado = await kmACoordenada(app, { ramal: "app-eje", km: 7.5, fecha: FECHA });
    const { km } = await coordenadaAKm(duena, {
      ramal: "app-eje",
      coordenada: { wgs84: await posicionGeodesica(duena, eje, 7.5) },
      fecha: FECHA,
    });
    expect(ubicado.sinEje).toBe(false);
    expect(km).toBeCloseTo(7.5, 2);
  });

  it("REQ-PLA-007: como crm_app, un eje y un punto fijo nuevos cierran la versión que regía y se les puede dar la baja", async () => {
    await altaDeRamal("app-versiones");
    const [lon, lat] = eje.vertices[0] as [number, number];
    const punto = { ramal: "app-versiones", km: 0, ubicacion: { wgs84: { lon, lat } } };
    for (const vigenteDesde of [VIGENTE_DESDE, "2022-01-01"]) {
      await comoApp(async (trx) => {
        await registrarEje(trx, { ramal: "app-versiones", vertices: eje.vertices, vigenteDesde });
        await registrarPuntoFijo(trx, { ...punto, vigenteDesde });
      });
    }
    await comoApp(async (trx) => {
      await darDeBajaEje(trx, { ramal: "app-versiones", desde: "2024-01-01" });
      await darDeBajaPuntoFijo(trx, { ramal: "app-versiones", km: 0, desde: "2024-01-01" });
    });
    const esperadas = [
      [VIGENTE_DESDE, "2022-01-01"],
      ["2022-01-01", "2024-01-01"],
    ];
    expect(await vigencias("ejes", "app-versiones")).toEqual(esperadas);
    expect(await vigencias("puntos_fijos", "app-versiones")).toEqual(esperadas);
  });

  it("REQ-PLA-007: como crm_app, registrarEstacion, cambiarKmDeEstacion y darDeBajaEstacion guardan la historia del km", async () => {
    await altaDeRamal("app-estacion");
    const { id: estacion } = await comoApp((trx) =>
      registrarEstacion(trx, { ramal: "app-estacion", nombre: "Tres", km: 3, vigenteDesde: VIGENTE_DESDE }),
    );
    await comoApp((trx) => cambiarKmDeEstacion(trx, { estacion, km: 3.2, vigenteDesde: "2022-01-01" }));
    await comoApp((trx) => darDeBajaEstacion(trx, { estacion, desde: "2024-01-01" }));
    expect(await vigencias("km_de_estaciones", "app-estacion")).toEqual([
      [VIGENTE_DESDE, "2022-01-01"],
      ["2022-01-01", "2024-01-01"],
    ]);
    // La historia se consulta a una fecha: antes del cambio, el km de entonces; desde la baja, nada.
    const kmAl = async (fecha: string) =>
      (await tramoEntre(app, { ramal: "app-estacion", kmDesde: 0, kmHasta: 10, fecha })).estaciones.map((e) => e.km);
    expect(await kmAl("2021-06-01")).toEqual([3]);
    expect(await kmAl("2023-06-01")).toEqual([3.2]);
    expect(await kmAl("2024-01-01")).toEqual([]);
  });

  it("REQ-PLA-007: como crm_app, una escritura que se revierte no deja nada en la red", async () => {
    const intento = comoApp(async (trx) => {
      await darDeAltaRamal(trx, { id: "app-revertido", linea: "prueba", nombre: "Ramal revertido" });
      throw new Error("el caso de uso falló después de escribir");
    });
    await expect(intento).rejects.toThrow("el caso de uso falló después de escribir");
    const { rows } = await sql`select 1 from red.ramales where id = 'app-revertido'`.execute(duena);
    expect(rows).toEqual([]);
  });
});

describe("crm_app no pisa ni borra la red", () => {
  it.each(
    TABLAS.flatMap((tabla): [string, string][] => [
      [`update en ${tabla}`, `update red.${tabla} set ${COLUMNA[tabla]} = ${COLUMNA[tabla]}`],
      [`delete en ${tabla}`, `delete from red.${tabla}`],
      // Una vista no se puede vaciar, con ningún permiso: se vacía su tabla, que también está en la lista.
      ...(VISTAS.includes(tabla)
        ? []
        : ([[`truncate en ${tabla}`, `truncate red.${tabla} cascade`]] satisfies [string, string][])),
    ]),
  )("REQ-PLA-007: como crm_app, %s falla con permiso denegado", async (_caso, sentencia) => {
    expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
  });

  it.each(VISTAS)("REQ-PLA-007: red.%s es una vista: no se vacía ni con la credencial dueña", async (vista) => {
    for (const pool of [base.poolApp, base.pool]) {
      expect(await codigoDe(pool.query(`truncate red.${vista} cascade`))).toBe("42809");
    }
  });

  it.each([
    ["lineas", ["codigo"], ["nombre"]],
    ["ramales", ["id", "linea"], ["nombre"]],
    // Además del nombre, si se liberó para que lo use otra estación (T1-528).
    ["estaciones", ["id", "ramal"], ["nombre", "nombre_liberado"]],
  ] as const)(
    "REQ-PLA-007: como crm_app, en red.%s se cambia lo del nombre y ninguna otra columna, el código incluido, ni junto con el nombre",
    async (tabla, otras, delNombre) => {
      const { rows } = await sql<{ columna: string }>`
        select attname as columna from pg_attribute
         where attrelid = ${`red.${tabla}`}::regclass and attnum > 0 and not attisdropped
         order by attnum`.execute(duena);
      expect(rows.map((f) => f.columna)).toEqual([...otras, ...delNombre]);
      expect(await codigoDe(base.poolApp.query(`update red.${tabla} set nombre = nombre`))).toBeUndefined();
      for (const columna of otras) {
        // `default` es lo único que PostgreSQL deja asignar a una identity: así el rechazo es por permiso.
        for (const cambios of [`${columna} = default`, `nombre = nombre, ${columna} = default`]) {
          const sentencia = `update red.${tabla} set ${cambios}`;
          expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
        }
      }
    },
  );

  it.each(VERSIONADAS)(
    "REQ-PLA-007: como crm_app, en red.%s no se cambia desde cuándo rige una versión, ni junto con su baja",
    async (tabla) => {
      for (const cambios of [
        "vigente_desde = vigente_desde - 1",
        "vigente_hasta = '2030-01-01', vigente_desde = vigente_desde - 1",
      ]) {
        const sentencia = `update red.${tabla} set ${cambios}`;
        expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
      }
    },
  );

  it("REQ-PLA-007: como crm_app, la baja ya puesta no se mueve ni se quita", async () => {
    await enTransaccion(app, async (trx) => {
      await darDeAltaRamal(trx, { id: "app-baja", linea: "prueba", nombre: "Ramal con baja" });
      await registrarEje(trx, { ramal: "app-baja", vertices: eje.vertices, vigenteDesde: VIGENTE_DESDE });
      await darDeBajaEje(trx, { ramal: "app-baja", desde: "2024-01-01" });
    });
    // restrict_violation: lo rechaza el trigger proteger_historia (0002), no el permiso.
    for (const hasta of ["null", "'2025-01-01'"]) {
      const sentencia = `update red.ejes set vigente_hasta = ${hasta} where ramal = 'app-baja'`;
      expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("23001");
    }
  });

  it("REQ-PLA-007: como crm_app, no se agrega una versión ya cerrada: la historia no se reescribe", async () => {
    for (const sentencia of [
      `insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde, vigente_hasta)
         select id, ramal, 999, '2015-01-01', '2016-01-01' from red.estaciones where ramal = 'prueba-app'`,
      `insert into red.versiones_de_km_de_estaciones (estacion, ramal, km, vigente_desde, vigente_hasta)
         select id, ramal, 999, '2015-01-01', '2016-01-01' from red.estaciones where ramal = 'prueba-app'`,
      `insert into red.ejes (ramal, eje, vigente_desde, vigente_hasta)
         select ramal, eje, '2015-01-01', '2016-01-01' from red.ejes where ramal = 'prueba-app'`,
      `insert into red.puntos_fijos (ramal, km, ubicacion, vigente_desde, vigente_hasta)
         select ramal, km, ubicacion, '2015-01-01', '2016-01-01' from red.puntos_fijos where ramal = 'prueba-app'`,
    ]) {
      expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
    }
  });

  it("REQ-PLA-007: como crm_app, la calibración no se agrega a mano: la ponen los triggers", async () => {
    const otra = `insert into red.calibracion (eje, punto_fijo, fraccion)
      select c.eje, c.punto_fijo, 0.5 from red.calibracion c join red.ejes e on e.id = c.eje where e.ramal = 'prueba-app'`;
    expect(await codigoDe(base.poolApp.query(otra))).toBe("42501");
  });

  it.each(["calibrar_eje", "calibrar_punto_fijo"])(
    "REQ-PLA-007: red.%s corre con los derechos de su dueño, con el search_path fijo, y crm_app no lo puede usar en otra tabla",
    async (funcion) => {
      const { rows } = await sql<{ definer: boolean; config: string[]; ejecuta: boolean }>`
        select p.prosecdef as definer, p.proconfig as config, has_function_privilege('crm_app', p.oid, 'EXECUTE') as ejecuta
          from pg_proc p where p.pronamespace = 'red'::regnamespace and p.proname = ${funcion}`.execute(duena);
      expect(rows).toEqual([
        { definer: true, config: ["search_path=pg_catalog, red, public, pg_temp"], ejecuta: false },
      ]);
    },
  );
});

describe("el catálogo no le da a crm_app más que leer, agregar, poner la baja y corregir el nombre", () => {
  it("REQ-PLA-007: USAGE sobre el esquema red y no CREATE", async () => {
    const { rows } = await sql<{ usage: boolean; create: boolean }>`
      select has_schema_privilege('crm_app', 'red', 'USAGE') as usage,
             has_schema_privilege('crm_app', 'red', 'CREATE') as create`.execute(duena);
    expect(rows[0]).toEqual({ usage: true, create: false });
  });

  it.each(TABLAS)("REQ-PLA-007: sobre red.%s, SELECT, y de INSERT y UPDATE solo lo que le toca", async (tabla) => {
    const { rows } = await sql<Record<string, boolean>>`
      select has_table_privilege('crm_app', ${`red.${tabla}`}, 'SELECT') as select,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'INSERT') as insert,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'UPDATE') as update,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'DELETE') as delete,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'TRUNCATE') as truncate,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'REFERENCES') as references,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'TRIGGER') as trigger,
             has_any_column_privilege('crm_app', ${`red.${tabla}`}, 'INSERT') as insert_columna,
             has_any_column_privilege('crm_app', ${`red.${tabla}`}, 'UPDATE') as update_columna`.execute(duena);
    expect(rows[0]).toEqual({
      select: true,
      insert: (DE_ALTA_ENTERA as readonly string[]).includes(tabla),
      update: false,
      delete: false,
      truncate: false,
      references: false,
      trigger: false,
      insert_columna: tabla !== "calibracion",
      update_columna: tabla !== "calibracion",
    });
  });

  it("REQ-PLA-007: en las tablas por versiones, las únicas columnas que crm_app puede completar al agregar no incluyen la baja", async () => {
    const { rows } = await sql<{ columna: string }>`
      select c.relname || '.' || a.attname as columna
        from pg_class c join pg_attribute a on a.attrelid = c.oid
       where c.relnamespace = 'red'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and a.attnum > 0 and not a.attisdropped and not has_table_privilege('crm_app', c.oid, 'INSERT')
         and has_column_privilege('crm_app', c.oid, a.attnum, 'INSERT')
       order by 1`.execute(duena);
    expect(rows.map((f) => f.columna)).toEqual([
      "ejes.eje",
      "ejes.ramal",
      "ejes.vigente_desde",
      "km_de_estaciones.estacion",
      "km_de_estaciones.km",
      "km_de_estaciones.ramal",
      "km_de_estaciones.vigente_desde",
      "puntos_fijos.km",
      "puntos_fijos.ramal",
      "puntos_fijos.ubicacion",
      "puntos_fijos.vigente_desde",
      "versiones_de_km_de_estaciones.estacion",
      "versiones_de_km_de_estaciones.km",
      "versiones_de_km_de_estaciones.ramal",
      // De la que reemplaza, la base copia los días (T1-613): la aplicación no los elige.
      "versiones_de_km_de_estaciones.reemplaza_a",
      "versiones_de_km_de_estaciones.vigente_desde",
    ]);
  });

  it("REQ-PLA-007: las únicas columnas de red que crm_app puede cambiar son las vigente_hasta, los tres nombres, si se liberó el de una estación y la marca de un km mal cargado", async () => {
    const { rows } = await sql<{ columna: string }>`
      select c.relname || '.' || a.attname as columna
        from pg_class c join pg_attribute a on a.attrelid = c.oid
       where c.relnamespace = 'red'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and a.attnum > 0 and not a.attisdropped
         and has_column_privilege('crm_app', c.oid, a.attnum, 'UPDATE')
       order by 1`.execute(duena);
    expect(rows.map((f) => f.columna)).toEqual([
      "ejes.vigente_hasta",
      "estaciones.nombre",
      "estaciones.nombre_liberado",
      "km_de_estaciones.vigente_hasta",
      "lineas.nombre",
      "puntos_fijos.vigente_hasta",
      "ramales.nombre",
      "versiones_de_km_de_estaciones.mal_cargado_motivo",
      "versiones_de_km_de_estaciones.mal_cargado_por",
      "versiones_de_km_de_estaciones.vigente_hasta",
    ]);
  });

  it("REQ-PLA-007: ninguna tabla de red se queda fuera de estos controles", async () => {
    const { rows } = await sql<{ tabla: string }>`
      select relname as tabla from pg_class
       where relnamespace = 'red'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')`.execute(duena);
    expect(rows.map((f) => f.tabla).sort()).toEqual([...TABLAS].sort());
  });

  it("REQ-PLA-007: ningún privilegio sobre las secuencias identity del esquema red", async () => {
    const { rows } = await sql<{ secuencia: string; usage: boolean; select: boolean; update: boolean }>`
      select c.relname as secuencia,
             has_sequence_privilege('crm_app', c.oid, 'USAGE') as usage,
             has_sequence_privilege('crm_app', c.oid, 'SELECT') as select,
             has_sequence_privilege('crm_app', c.oid, 'UPDATE') as update
        from pg_class c
       where c.relkind = 'S' and c.relnamespace = 'red'::regnamespace
       order by c.relname`.execute(duena);
    // Las identity de estaciones, ejes, puntos_fijos y km_de_estaciones.
    expect(rows).toHaveLength(4);
    for (const fila of rows) expect(fila, fila.secuencia).toMatchObject({ usage: false, select: false, update: false });
  });

  it("REQ-PLA-007: el esquema red no abre tablas nuevas a crm_app por defecto", async () => {
    const { rows } = await sql<{ cantidad: number }>`
      select count(*)::int as cantidad from pg_default_acl d
       where d.defaclnamespace = 'red'::regnamespace`.execute(duena);
    expect(rows[0]?.cantidad).toBe(0);
  });
});
