// Barrido de los pedidos `en-curso` que superan el tiempo máximo (T1-222; REQ-PLA-011; técnico 9.2.6; ADR 0016) contra
// PostgreSQL real (ADR 0006): si el proceso del worker muere en el último intento, ningún manejador pasa el pedido a
// `fallido`. La misma tarea programada `exportacion.vencer-pedidos` lo hace, con su motivo propio, uno por transacción
// auditada y por `update` condicional sobre el intento que leyó. REQ-PLA-011 sigue en curso: lo cierra T1-61.

import { type Kysely, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MOTIVO_EN_CURSO_SIN_TERMINAR,
  TIEMPO_MAXIMO_EN_CURSO_MS,
  TIEMPO_MINIMO_EN_CURSO_MS,
} from "../dominio/avance.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareaDeVencimiento } from "../worker.ts";
import {
  ACTOR_DEL_VENCIMIENTO,
  aprobarPedido,
  fallarPedidoSinTerminar,
  fallarPedidosSinTerminar,
  marcarEnCurso,
  marcarListo,
  pedirExportacion,
} from "./index.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const AHORA = new Date("2027-03-01T12:00:00.000Z");
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const mas = (fecha: Date, ms: number) => new Date(fecha.getTime() + ms);

/** Un pedido aprobado por otra persona y en curso desde `desde` (su último intento). */
async function enCursoDesde(desde: Date): Promise<string> {
  const { id } = await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
    incluyeReservados: true,
    motivo: "Fin de la concesión",
  });
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  await marcarEnCurso(entorno.db, id, { reloj: relojFijo(desde) });
  return id;
}

const fila = (id: string) =>
  entorno.db.selectFrom("exportacion.pedidos").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

async function auditoriaDe(id: string) {
  const { rows } = await sql<{ actor: string; accion: string; antes: unknown; despues: unknown }>`
    select actor, accion, antes, despues from auditoria.registro
     where recurso = ${`exportacion.pedido/${id}`} order by secuencia`.execute(entorno.db);
  return rows;
}

const fallas = async (id: string) => (await auditoriaDe(id)).filter((r) => r.accion === "fallar");

const contextoDeTarea = () => ({
  trabajoId: "prueba",
  db: entorno.db as unknown as Kysely<object>,
  senal: new AbortController().signal,
});

describe("el tiempo máximo de un pedido en curso", () => {
  it("REQ-PLA-011: por omisión es 24 h, el mínimo es 6 h 15 min y el motivo es propio", () => {
    expect(TIEMPO_MAXIMO_EN_CURSO_MS).toBe(DIA);
    expect(TIEMPO_MINIMO_EN_CURSO_MS).toBe(6 * HORA + 15 * MINUTO);
    expect(MOTIVO_EN_CURSO_SIN_TERMINAR).toBe("el trabajo no terminó en el tiempo máximo");
    expect(MOTIVO_EN_CURSO_SIN_TERMINAR).not.toMatch(/venci|reintentos/i);
  });

  it("REQ-PLA-011: un valor menor que 6 h 15 min (o que no es un número finito) se rechaza al armar la tarea", () => {
    for (const malo of [TIEMPO_MINIMO_EN_CURSO_MS - 1, HORA, 0, -DIA, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => crearTareaDeVencimiento({ tiempoMaximoEnCursoMs: malo })).toThrow(
        expect.objectContaining({ codigo: "tiempo-maximo-invalido" }),
      );
    }
    expect(crearTareaDeVencimiento({ tiempoMaximoEnCursoMs: TIEMPO_MINIMO_EN_CURSO_MS }).nombre).toBe(
      "exportacion.vencer-pedidos",
    );
  });

  it("REQ-PLA-011: el barrido y el caso de uso por pedido también rechazan un valor menor que el mínimo, sin tocar nada", async () => {
    const id = await enCursoDesde(AHORA);
    const despues = relojFijo(mas(AHORA, 30 * DIA));
    await expect(
      fallarPedidosSinTerminar(entorno.db, { reloj: despues, tiempoMaximoMs: TIEMPO_MINIMO_EN_CURSO_MS - 1 }),
    ).rejects.toMatchObject({ codigo: "tiempo-maximo-invalido" });
    await expect(
      fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: 1, enCursoEn: AHORA },
        { reloj: despues, tiempoMaximoMs: HORA },
      ),
    ).rejects.toMatchObject({ codigo: "tiempo-maximo-invalido" });
    expect((await fila(id)).estado).toBe("en-curso");
    expect(await fallas(id)).toHaveLength(0);
  });
});

describe("tarea programada exportacion.vencer-pedidos: los pedidos en curso sin terminar", () => {
  it("REQ-PLA-011: uno con su último intento más viejo que el tiempo máximo pasa a `fallido` con el motivo propio, auditado; uno más nuevo no cambia", async () => {
    const base = mas(AHORA, 100 * DIA);
    const viejo = await enCursoDesde(base);
    const justo = await enCursoDesde(mas(base, 1));
    const nuevo = await enCursoDesde(mas(base, HORA));
    const corte = mas(base, TIEMPO_MAXIMO_EN_CURSO_MS + 1);
    await crearTareaDeVencimiento({ reloj: relojFijo(corte) }).manejar(contextoDeTarea());

    expect(await fila(viejo)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR,
      fallido_en: corte,
      en_curso_en: base,
      intentos: 1,
    });
    // En instante: justo en el límite (`en_curso_en` = ahora - tiempo máximo) todavía no falla.
    expect((await fila(justo)).estado).toBe("en-curso");
    expect((await fila(nuevo)).estado).toBe("en-curso");
    expect(await fallas(justo)).toHaveLength(0);
    expect(await fallas(nuevo)).toHaveLength(0);
    expect(await fallas(viejo)).toEqual([
      {
        actor: ACTOR_DEL_VENCIMIENTO,
        accion: "fallar",
        antes: { estado: "en-curso", intentos: 1, enCursoEn: base.toISOString() },
        despues: expect.objectContaining({
          pedidoId: viejo,
          estado: "fallido",
          motivoDeFalla: MOTIVO_EN_CURSO_SIN_TERMINAR,
        }),
      },
    ]);
  });

  it("REQ-PLA-011: correrla dos veces da lo mismo: una sola falla y una sola auditoría", async () => {
    const base = mas(AHORA, 200 * DIA);
    const id = await enCursoDesde(base);
    const corte = relojFijo(mas(base, 2 * DIA));
    expect(await fallarPedidosSinTerminar(entorno.db, { reloj: corte })).toBeGreaterThanOrEqual(1);
    expect(await fallarPedidosSinTerminar(entorno.db, { reloj: corte })).toBe(0);
    await crearTareaDeVencimiento({ reloj: corte }).manejar(contextoDeTarea());
    expect((await fila(id)).estado).toBe("fallido");
    expect(await fallas(id)).toHaveLength(1);
  });

  it("REQ-PLA-011: el tiempo máximo configurado se respeta, en la tarea y en el barrido", async () => {
    const base = mas(AHORA, 300 * DIA);
    const id = await enCursoDesde(base);
    const corte = relojFijo(mas(base, 8 * HORA));
    // Por omisión (24 h), a las 8 h todavía reintenta.
    await crearTareaDeVencimiento({ reloj: corte }).manejar(contextoDeTarea());
    expect((await fila(id)).estado).toBe("en-curso");
    // Con 9 h, tampoco.
    await fallarPedidosSinTerminar(entorno.db, { reloj: corte, tiempoMaximoMs: 9 * HORA });
    expect((await fila(id)).estado).toBe("en-curso");
    // Con 7 h, sí.
    await crearTareaDeVencimiento({ reloj: corte, tiempoMaximoEnCursoMs: 7 * HORA }).manejar(contextoDeTarea());
    expect(await fila(id)).toMatchObject({ estado: "fallido", motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR });
  });

  it("REQ-PLA-011: un pedido que pasa a `listo` entre la lectura y el update no se toca y no se audita la falla", async () => {
    const base = mas(AHORA, 400 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    const despues = mas(base, 2 * DIA);
    // El reintento termina entre la lectura del barrido y su update.
    await marcarListo(
      entorno.db,
      id,
      {
        clave: "exportaciones/concesion.tar",
        version: "v-1",
        manifiesto: { archivos: [] },
        venceEl: mas(despues, DIA),
      },
      { reloj: relojFijo(despues) },
    );
    expect(
      await fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: leido.intentos, enCursoEn: leido.en_curso_en as Date },
        { reloj: relojFijo(mas(despues, 1)), actor: ACTOR_DEL_VENCIMIENTO },
      ),
    ).toBe(false);
    expect(await fila(id)).toMatchObject({ estado: "listo", motivo_de_falla: null, fallido_en: null });
    expect(await fallas(id)).toHaveLength(0);
  });

  it("REQ-PLA-011: un pedido que un reintento retomó entre la lectura y el update no se toca", async () => {
    const base = mas(AHORA, 500 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    const despues = mas(base, 2 * DIA);
    await marcarEnCurso(entorno.db, id, { reloj: relojFijo(despues) });
    expect(
      await fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: leido.intentos, enCursoEn: leido.en_curso_en as Date },
        { reloj: relojFijo(mas(despues, 1)) },
      ),
    ).toBe(false);
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 2, en_curso_en: despues });
    expect(await fallas(id)).toHaveLength(0);
  });

  it("REQ-PLA-011: el caso de uso por pedido con lo que leyó pasa el pedido a `fallido`; con un id que no es uuid devuelve false", async () => {
    const base = mas(AHORA, 600 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    const reloj = relojFijo(mas(base, 2 * DIA));
    const intento = { intentos: leido.intentos, enCursoEn: leido.en_curso_en as Date };
    expect(await fallarPedidoSinTerminar(entorno.db, "no-es-uuid", intento, { reloj })).toBe(false);
    expect(await fallarPedidoSinTerminar(entorno.db, id, intento, { reloj })).toBe(true);
    expect(await fallarPedidoSinTerminar(entorno.db, id, intento, { reloj })).toBe(false);
    expect((await fila(id)).estado).toBe("fallido");
    expect(await fallas(id)).toHaveLength(1);
  });

  it("REQ-PLA-011: respeta la señal de corte y recorre más de un lote", async () => {
    const base = mas(AHORA, 700 * DIA);
    const ids: string[] = [];
    for (let i = 0; i < 105; i++) ids.push(await enCursoDesde(mas(base, i)));
    const corte = relojFijo(mas(base, 2 * DIA));
    const cortada = new AbortController();
    cortada.abort();
    expect(await fallarPedidosSinTerminar(entorno.db, { reloj: corte, senal: cortada.signal })).toBe(0);
    await crearTareaDeVencimiento({ reloj: corte }).manejar({ ...contextoDeTarea(), senal: cortada.signal });
    expect((await fila(ids[0] as string)).estado).toBe("en-curso");
    // Los 105 de esta prueba, más los en curso que dejaron las anteriores (ya superan el tiempo máximo).
    expect(await fallarPedidosSinTerminar(entorno.db, { reloj: corte })).toBeGreaterThanOrEqual(105);
    const estados = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select("estado")
      .where("id", "in", ids)
      .execute();
    expect(estados.every((e) => e.estado === "fallido")).toBe(true);
  });
});
