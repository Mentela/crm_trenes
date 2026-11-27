// Escritura de la red dentro de la transacción del caso de uso que la llama (ADR 0009 §1): el paquete no abre
// transacciones ni audita; `modulos/red-ferroviaria` audita y publica el evento en la misma transacción.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql, type Transaction } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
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
import { type Entorno, type EsquemaDePrueba, prepararEntorno } from "./pruebas.test-utils.ts";

const VERTICES: [number, number][] = [
  [-65, -27],
  [-65, -26.9],
];

let entorno: Entorno;

async function codigoDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    return error instanceof ErrorDeDominio ? `${error.codigo} ${error.estado}` : String(error);
  }
  return "sin-error";
}

const enTrx = <T>(trabajo: (trx: Transaction<EsquemaDePrueba>) => Promise<T>) =>
  entorno.db.transaction().execute(trabajo);

beforeAll(async () => {
  entorno = await prepararEntorno();
  await enTrx((trx) => darDeAltaRamal(trx, { id: "escritura", linea: "prueba", nombre: "Escritura" }));
});

afterAll(async () => {
  await entorno?.cerrar();
});

describe("escritura en la transacción del llamador", () => {
  it("REQ-RED-024: si el caso de uso se revierte, no queda nada de lo que escribió", async () => {
    const { db } = entorno;
    const revertir = new Error("el caso de uso falló después de escribir");
    await expect(
      enTrx(async (trx) => {
        await darDeAltaLinea(trx, { codigo: "revertida", nombre: "Revertida" });
        await darDeAltaRamal(trx, { id: "revertido", linea: "revertida", nombre: "Revertido" });
        await registrarEje(trx, { ramal: "revertido", vertices: VERTICES, vigenteDesde: "2020-01-01" });
        await registrarPuntoFijo(trx, {
          ramal: "revertido",
          km: 0,
          ubicacion: { wgs84: { lon: -65, lat: -27 } },
          vigenteDesde: "2020-01-01",
        });
        await registrarEstacion(trx, { ramal: "revertido", nombre: "Revertida", km: 0, vigenteDesde: "2020-01-01" });
        throw revertir;
      }),
    ).rejects.toBe(revertir);

    const { rows } = await sql<{ cantidad: number }>`
      select (select count(*) from red.lineas where codigo = 'revertida')
           + (select count(*) from red.ramales where id = 'revertido')
           + (select count(*) from red.ejes where ramal = 'revertido')
           + (select count(*) from red.puntos_fijos where ramal = 'revertido')
           + (select count(*) from red.estaciones where ramal = 'revertido')
           + (select count(*) from red.km_de_estaciones where ramal = 'revertido') as cantidad`.execute(db);
    expect(Number(rows[0]?.cantidad)).toBe(0);
  });

  it("REQ-RED-024: rechaza escribir con una conexión que no es una transacción", async () => {
    const { db } = entorno;
    await expect(darDeAltaRamal(db, { id: "suelto", linea: "prueba", nombre: "Suelto" })).rejects.toThrow(
      /transacción del caso de uso/,
    );
    await expect(
      registrarEje(db, { ramal: "escritura", vertices: VERTICES, vigenteDesde: "2020-01-01" }),
    ).rejects.toThrow(/transacción del caso de uso/);
    const { rows } = await sql`select 1 from red.ramales where id = 'suelto'`.execute(db);
    expect(rows).toEqual([]);
  });

  it("REQ-RED-024: el paquete no audita ni publica eventos: no depende de auditoría ni de eventos", async () => {
    const paquete = JSON.parse(await readFile(path.resolve(import.meta.dirname, "../package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(paquete.dependencies).sort()).toEqual(["@crm/db", "@crm/nucleo", "kysely"]);
  });

  it("REQ-RED-024: un punto fijo se puede cargar en POSGAR 07, con la faja que indica su coordenada x", async () => {
    const { db } = entorno;
    // El mismo punto (65° O, 27° S) en la faja 4 (meridiano central 63° O, EPSG 5346).
    const { rows } = await sql<{ x: number; y: number }>`
      select public.st_x(p) as x, public.st_y(p) as y
        from (select public.st_transform(public.st_setsrid(public.st_makepoint(-65, -27), 4326), 5346) as p) as t`.execute(
      db,
    );
    const { x, y } = rows[0] as { x: number; y: number };
    expect(Math.floor(x / 1_000_000)).toBe(4);
    await enTrx((trx) =>
      registrarPuntoFijo(trx, {
        ramal: "escritura",
        km: 0,
        ubicacion: { posgar07: { x, y } },
        vigenteDesde: "2020-01-01",
      }),
    );
    const guardado = await sql<{ lon: number; lat: number }>`
      select public.st_x(ubicacion) as lon, public.st_y(ubicacion) as lat from red.puntos_fijos
       where ramal = 'escritura' and km = 0`.execute(db);
    expect(guardado.rows).toEqual([{ lon: expect.closeTo(-65, 8), lat: expect.closeTo(-27, 8) }]);
  });

  it("REQ-RED-024: rechaza lo que no existe, lo duplicado y las entradas inválidas", async () => {
    const vigenteDesde = "2020-01-01";
    expect(
      await codigoDe(enTrx((trx) => darDeAltaRamal(trx, { id: "otro", linea: "no-existe", nombre: "Otro" }))),
    ).toBe("no-encontrado 404");
    expect(
      await codigoDe(enTrx((trx) => darDeAltaRamal(trx, { id: "escritura", linea: "prueba", nombre: "Repetido" }))),
    ).toBe("conflicto 409");
    expect(
      await codigoDe(enTrx((trx) => darDeAltaLinea(trx, { codigo: "prueba", nombre: "Línea de prueba otra vez" }))),
    ).toBe("conflicto 409");
    expect(await codigoDe(enTrx((trx) => darDeAltaRamal(trx, { id: "Mal Id", linea: "prueba", nombre: "x" })))).toBe(
      "ubicacion-invalida 400",
    );
    expect(
      await codigoDe(enTrx((trx) => registrarEje(trx, { ramal: "no-existe", vertices: VERTICES, vigenteDesde }))),
    ).toBe("no-encontrado 404");
    expect(
      await codigoDe(
        enTrx((trx) =>
          registrarPuntoFijo(trx, {
            ramal: "no-existe",
            km: 1,
            ubicacion: { wgs84: { lon: -65, lat: -27 } },
            vigenteDesde,
          }),
        ),
      ),
    ).toBe("no-encontrado 404");
    expect(
      await codigoDe(enTrx((trx) => registrarEstacion(trx, { ramal: "no-existe", nombre: "x", km: 1, vigenteDesde }))),
    ).toBe("no-encontrado 404");
    expect(await codigoDe(enTrx((trx) => cambiarKmDeEstacion(trx, { estacion: "999999", km: 1, vigenteDesde })))).toBe(
      "no-encontrado 404",
    );
    expect(await codigoDe(enTrx((trx) => darDeBajaEstacion(trx, { estacion: "999999", desde: vigenteDesde })))).toBe(
      "no-encontrado 404",
    );
    expect(
      await codigoDe(enTrx((trx) => darDeBajaPuntoFijo(trx, { ramal: "escritura", km: 77, desde: "2021-01-01" }))),
    ).toBe("no-encontrado 404");
    expect(await codigoDe(enTrx((trx) => darDeBajaEje(trx, { ramal: "escritura", desde: "2021-01-01" })))).toBe(
      "no-encontrado 404",
    );
    expect(
      await codigoDe(
        enTrx((trx) => registrarEje(trx, { ramal: "escritura", vertices: VERTICES, vigenteDesde: "2020-02-30" })),
      ),
    ).toBe("ubicacion-invalida 400");
    for (const fecha of ["2020-13-01", "1-1-2020", ""]) {
      expect(await codigoDe(enTrx((trx) => darDeBajaEje(trx, { ramal: "escritura", desde: fecha })))).toBe(
        "ubicacion-invalida 400",
      );
    }
    expect(
      await codigoDe(
        enTrx((trx) => registrarEstacion(trx, { ramal: "escritura", nombre: "x", km: Number.NaN, vigenteDesde })),
      ),
    ).toBe("ubicacion-invalida 400");
    // numeric(9, 3): un km de un millón no entra en la columna.
    expect(
      await codigoDe(
        enTrx((trx) => registrarEstacion(trx, { ramal: "escritura", nombre: "x", km: 1e6, vigenteDesde })),
      ),
    ).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(enTrx((trx) => registrarEstacion(trx, { ramal: "escritura", nombre: " ", km: 1, vigenteDesde }))),
    ).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(
        enTrx((trx) =>
          registrarPuntoFijo(trx, {
            ramal: "escritura",
            km: 1,
            ubicacion: { posgar07: { x: 9_500_000, y: 7_000_000 } },
            vigenteDesde,
          }),
        ),
      ),
    ).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(
        enTrx((trx) =>
          registrarEje(trx, {
            ramal: "escritura",
            vertices: [
              [-65, -27],
              [-65, -27],
            ],
            vigenteDesde,
          }),
        ),
      ),
    ).toBe("ubicacion-invalida 400");
  });

  it("REQ-RED-024: una estación repetida en el ramal es un conflicto", async () => {
    await enTrx((trx) =>
      registrarEstacion(trx, { ramal: "escritura", nombre: "Única", km: 3, vigenteDesde: "2020-01-01" }),
    );
    expect(
      await codigoDe(
        enTrx((trx) =>
          registrarEstacion(trx, { ramal: "escritura", nombre: "Única", km: 4, vigenteDesde: "2020-01-01" }),
        ),
      ),
    ).toBe("conflicto 409");
  });
});
