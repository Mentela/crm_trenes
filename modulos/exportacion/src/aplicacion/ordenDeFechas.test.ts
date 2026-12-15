// El avance del pedido respeta el orden de sus fechas aunque el reloj del llamador vaya atrás (T1-270; REQ-PLA-011;
// técnico 9.2.6; ADR 0016) contra PostgreSQL real (ADR 0006). La migración 0005 (T1-184) exige
// en_curso_en >= resuelto_en, listo_en >= en_curso_en, fallido_en >= la fecha del estado anterior y
// vencido_en >= listo_en. La aprobación escribe `resuelto_en` con el `now()` de la base; el worker y la descarga
// escriben con su propio reloj, que puede ir atrás del de la base (otra máquina, otro contenedor): con un reloj
// atrasado, cada avance tiene que dejar las fechas en orden en vez de chocar con el `check`.

import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MOTIVO_EN_CURSO_SIN_TERMINAR } from "../dominio/avance.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import {
  aprobarPedido,
  descargarExportacion,
  fallarPedidosSinTerminar,
  marcarEnCurso,
  marcarFallido,
  marcarListo,
  marcarVencido,
  pedirExportacion,
  SIN_TRABAJOS_EN_LA_COLA,
} from "./index.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

/** El reloj del llamador, muy atrás del `now()` de la base con el que se aprobó el pedido. */
const ATRASADO = new Date("2020-01-01T12:00:00.000Z");
const HORA = 60 * 60 * 1000;
const mas = (fecha: Date, ms: number) => new Date(fecha.getTime() + ms);
const atrasado = (ms = 0) => ({ reloj: relojFijo(mas(ATRASADO, ms)) });

const archivo = (venceEl: Date) => ({
  clave: "exportaciones/concesion.tar",
  version: "v-1",
  manifiesto: { archivos: [{ nombre: "sucesos.csv", sha256: "abc" }] },
  venceEl,
});

/** Aprobado por otra persona con el `now()` de la base, como `aprobarPedido` y el ayudante del worker. */
async function aprobado(): Promise<string> {
  const { id } = await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
    incluyeReservados: true,
    motivo: "Fin de la concesión",
  });
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  return id;
}

const fila = (id: string) =>
  entorno.db.selectFrom("exportacion.pedidos").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

const ms = (fecha: Date | null) => {
  if (fecha === null) throw new Error("fecha nula");
  return fecha.getTime();
};

describe("orden de las fechas del pedido con el reloj del llamador atrasado (0005, T1-184)", () => {
  it("REQ-PLA-011: marcarEnCurso con el reloj atrás de la aprobación deja en_curso_en en la resolución, no choca con `orden_en_curso_tras_resolucion`", async () => {
    const id = await aprobado();
    const pedido = await marcarEnCurso(entorno.db, id, atrasado());
    expect(pedido).toMatchObject({ estado: "en-curso", intentos: 1 });
    const f = await fila(id);
    expect(ms(f.en_curso_en)).toBeGreaterThanOrEqual(ms(f.resuelto_en));
    expect(ms(f.en_curso_en)).toBeGreaterThan(mas(ATRASADO, HORA).getTime());
  });

  it("REQ-PLA-011: un reintento con el reloj atrasado no hace retroceder en_curso_en ni lo deja antes de la resolución", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, atrasado());
    const primero = ms((await fila(id)).en_curso_en);
    await marcarEnCurso(entorno.db, id, atrasado(HORA));
    const f = await fila(id);
    expect(f.intentos).toBe(2);
    expect(ms(f.en_curso_en)).toBeGreaterThanOrEqual(primero);
    expect(ms(f.en_curso_en)).toBeGreaterThanOrEqual(ms(f.resuelto_en));
  });

  it("REQ-PLA-011: marcarListo con el reloj atrasado deja listo_en no antes de en_curso_en (`orden_listo_tras_en_curso`)", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, atrasado());
    await marcarListo(entorno.db, id, archivo(mas(ATRASADO, 2 * HORA)), atrasado(HORA));
    const f = await fila(id);
    expect(f.estado).toBe("listo");
    expect(ms(f.listo_en)).toBeGreaterThanOrEqual(ms(f.en_curso_en));
  });

  it("REQ-PLA-011: marcarFallido con el reloj atrasado, desde aprobado y desde en curso, deja fallido_en no antes del estado anterior (`orden_fallido_tras_lo_anterior`)", async () => {
    const desdeAprobado = await aprobado();
    await marcarFallido(entorno.db, desdeAprobado, "falló la conexión", atrasado());
    const a = await fila(desdeAprobado);
    expect(a.estado).toBe("fallido");
    expect(ms(a.fallido_en)).toBeGreaterThanOrEqual(ms(a.resuelto_en));

    const desdeEnCurso = await aprobado();
    await marcarEnCurso(entorno.db, desdeEnCurso, atrasado());
    await marcarFallido(entorno.db, desdeEnCurso, "falló la conexión", atrasado(HORA));
    const c = await fila(desdeEnCurso);
    expect(c.estado).toBe("fallido");
    expect(ms(c.fallido_en)).toBeGreaterThanOrEqual(ms(c.en_curso_en));
  });

  it("REQ-PLA-011: marcarVencido con el reloj atrasado deja vencido_en no antes de listo_en (`orden_vencido_tras_listo`)", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, atrasado());
    await marcarListo(entorno.db, id, archivo(mas(ATRASADO, 2 * HORA)), atrasado(HORA));
    expect(await marcarVencido(entorno.db, id, atrasado(3 * HORA))).toBe(true);
    const f = await fila(id);
    expect(f.estado).toBe("vencido");
    expect(ms(f.vencido_en)).toBeGreaterThanOrEqual(ms(f.listo_en));
  });

  it("REQ-PLA-011: la descarga sin archivo con el reloj atrasado pasa el pedido a fallido con fallido_en no antes de listo_en", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, atrasado());
    await marcarListo(entorno.db, id, archivo(mas(ATRASADO, 3 * HORA)), atrasado(HORA));
    entorno.reloj.fijar(mas(ATRASADO, 2 * HORA));
    await expect(descargarExportacion(entorno.dependencias, USUARIOS.ana, id)).rejects.toMatchObject({
      codigo: "archivo-no-disponible",
    });
    const f = await fila(id);
    expect(f.estado).toBe("fallido");
    expect(ms(f.fallido_en)).toBeGreaterThanOrEqual(ms(f.listo_en));
  });

  it("REQ-PLA-011: el barrido de pedidos en curso usa el en_curso_en que quedó (la resolución) y lo pasa a fallido pasado el tiempo máximo", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, atrasado());
    const enCursoEn = ms((await fila(id)).en_curso_en);
    // Antes del tiempo máximo desde el en_curso_en escrito (aunque sea mucho después del reloj atrasado): no lo toca.
    await fallarPedidosSinTerminar(entorno.db, {
      trabajos: SIN_TRABAJOS_EN_LA_COLA,
      reloj: relojFijo(new Date(enCursoEn + 23 * HORA)),
    });
    expect((await fila(id)).estado).toBe("en-curso");
    await fallarPedidosSinTerminar(entorno.db, {
      trabajos: SIN_TRABAJOS_EN_LA_COLA,
      reloj: relojFijo(new Date(enCursoEn + 25 * HORA)),
    });
    const f = await fila(id);
    expect(f).toMatchObject({ estado: "fallido", motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR });
    expect(ms(f.fallido_en)).toBeGreaterThanOrEqual(ms(f.en_curso_en));
  });
});
