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
  TIEMPO_TOPE_EN_CURSO_MS,
} from "../dominio/avance.ts";
import {
  type Entorno,
  instanteBaseDePrueba,
  prepararEntorno,
  SIN_TRABAJOS_EN_LA_COLA,
  USUARIOS,
} from "../entorno.test-utils.ts";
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
  AHORA = await instanteBaseDePrueba(entorno.db);
});

afterAll(() => entorno?.cerrar());

/** Relativo a la fecha real de la base (T1-272): se fija en `beforeAll`. */
let AHORA: Date;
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
  it("REQ-PLA-011: por omisión es 24 h, el mínimo es 13 h, el tope es 30 días y el motivo es propio", () => {
    expect(TIEMPO_MAXIMO_EN_CURSO_MS).toBe(DIA);
    // 6 h de vencimiento, 1 min de detección, hasta 20 min de espera con jitter antes del tercer intento y un trabajo de
    // otro pedido adelante en la cola (batchSize 1): 12 h 22 min.
    expect(TIEMPO_MINIMO_EN_CURSO_MS).toBe(13 * HORA);
    expect(TIEMPO_TOPE_EN_CURSO_MS).toBe(30 * DIA);
    expect(MOTIVO_EN_CURSO_SIN_TERMINAR).toBe("el trabajo no terminó en el tiempo máximo");
    expect(MOTIVO_EN_CURSO_SIN_TERMINAR).not.toMatch(/venci|reintentos/i);
  });

  it("REQ-PLA-011: un valor menor que 13 h (o que no es un número finito) se rechaza al armar la tarea", () => {
    for (const malo of [
      TIEMPO_MINIMO_EN_CURSO_MS - 1,
      12 * HORA + 22 * MINUTO,
      8 * HORA,
      6 * HORA + 20 * MINUTO,
      HORA,
      0,
      -DIA,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() => crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, tiempoMaximoEnCursoMs: malo })).toThrow(
        expect.objectContaining({ codigo: "tiempo-maximo-invalido" }),
      );
    }
    expect(
      crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, tiempoMaximoEnCursoMs: TIEMPO_MINIMO_EN_CURSO_MS })
        .nombre,
    ).toBe("exportacion.vencer-pedidos");
  });

  it("REQ-PLA-011: un valor mayor que 30 días se rechaza al armar la tarea, no al correrla; 30 días justos se aceptan", async () => {
    for (const malo of [TIEMPO_TOPE_EN_CURSO_MS + 1, 365 * DIA, Number.MAX_SAFE_INTEGER]) {
      expect(() => crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, tiempoMaximoEnCursoMs: malo })).toThrow(
        expect.objectContaining({ codigo: "tiempo-maximo-invalido" }),
      );
    }
    // La tarea armada con el tope corre sin volver a fallar por el valor.
    const tope = crearTareaDeVencimiento({
      trabajos: SIN_TRABAJOS_EN_LA_COLA,
      reloj: relojFijo(AHORA),
      tiempoMaximoEnCursoMs: TIEMPO_TOPE_EN_CURSO_MS,
    });
    expect(tope.nombre).toBe("exportacion.vencer-pedidos");
    await expect(tope.manejar(contextoDeTarea())).resolves.toBeUndefined();
    await expect(
      fallarPedidosSinTerminar(entorno.db, {
        trabajos: SIN_TRABAJOS_EN_LA_COLA,
        reloj: relojFijo(AHORA),
        tiempoMaximoMs: TIEMPO_TOPE_EN_CURSO_MS + 1,
      }),
    ).rejects.toMatchObject({ codigo: "tiempo-maximo-invalido" });
  });

  it("REQ-PLA-011: el barrido y el caso de uso por pedido también rechazan un valor menor que el mínimo, sin tocar nada", async () => {
    const id = await enCursoDesde(AHORA);
    const despues = relojFijo(mas(AHORA, 30 * DIA));
    await expect(
      fallarPedidosSinTerminar(entorno.db, {
        trabajos: SIN_TRABAJOS_EN_LA_COLA,
        reloj: despues,
        tiempoMaximoMs: TIEMPO_MINIMO_EN_CURSO_MS - 1,
      }),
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
    await crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: relojFijo(corte) }).manejar(
      contextoDeTarea(),
    );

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
    expect(
      await fallarPedidosSinTerminar(entorno.db, { trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte }),
    ).toBeGreaterThanOrEqual(1);
    expect(await fallarPedidosSinTerminar(entorno.db, { trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte })).toBe(0);
    await crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte }).manejar(contextoDeTarea());
    expect((await fila(id)).estado).toBe("fallido");
    expect(await fallas(id)).toHaveLength(1);
  });

  it("REQ-PLA-011: el tiempo máximo configurado se respeta, en la tarea y en el barrido", async () => {
    const base = mas(AHORA, 300 * DIA);
    const id = await enCursoDesde(base);
    const corte = relojFijo(mas(base, 20 * HORA));
    // Por omisión (24 h), a las 20 h todavía reintenta.
    await crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte }).manejar(contextoDeTarea());
    expect((await fila(id)).estado).toBe("en-curso");
    // Con 21 h, tampoco.
    await fallarPedidosSinTerminar(entorno.db, {
      trabajos: SIN_TRABAJOS_EN_LA_COLA,
      reloj: corte,
      tiempoMaximoMs: 21 * HORA,
    });
    expect((await fila(id)).estado).toBe("en-curso");
    // Con 14 h, sí.
    await crearTareaDeVencimiento({
      trabajos: SIN_TRABAJOS_EN_LA_COLA,
      reloj: corte,
      tiempoMaximoEnCursoMs: 14 * HORA,
    }).manejar(contextoDeTarea());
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

  // Las tres pruebas siguientes discriminan las guardas del `update` condicional: el reintento retomado también supera
  // el tiempo máximo, así que sin la guarda sobre `intentos` y `en_curso_en` el pedido pasaría a `fallido`.
  it("REQ-PLA-011: un pedido que un reintento retomó entre la lectura y el update no se toca, aunque el reintento también supere el tiempo máximo", async () => {
    const base = mas(AHORA, 500 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    const retomado = mas(base, HORA);
    await marcarEnCurso(entorno.db, id, { reloj: relojFijo(retomado) });
    expect(
      await fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: leido.intentos, enCursoEn: leido.en_curso_en as Date },
        { reloj: relojFijo(mas(base, 2 * DIA)) },
      ),
    ).toBe(false);
    expect(await fila(id)).toMatchObject({
      estado: "en-curso",
      intentos: 2,
      en_curso_en: retomado,
      motivo_de_falla: null,
      fallido_en: null,
    });
    expect(await fallas(id)).toHaveLength(0);
  });

  it("REQ-PLA-011: un reintento que retomó con el mismo `en_curso_en` (reloj atrasado) no se toca: guarda sobre `intentos`", async () => {
    const base = mas(AHORA, 510 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    // `marcarEnCurso` no retrocede `en_curso_en`: con un reloj atrasado suma el intento y deja el instante leído.
    await marcarEnCurso(entorno.db, id, { reloj: relojFijo(mas(base, -HORA)) });
    expect(await fila(id)).toMatchObject({ intentos: 2, en_curso_en: base });
    expect(
      await fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: leido.intentos, enCursoEn: leido.en_curso_en as Date },
        { reloj: relojFijo(mas(base, 2 * DIA)) },
      ),
    ).toBe(false);
    expect((await fila(id)).estado).toBe("en-curso");
    expect(await fallas(id)).toHaveLength(0);
  });

  it("REQ-PLA-011: un intento leído con los mismos `intentos` pero otro `en_curso_en` no se toca: guarda sobre `en_curso_en`", async () => {
    const base = mas(AHORA, 520 * DIA);
    const id = await enCursoDesde(base);
    const leido = await fila(id);
    expect(
      await fallarPedidoSinTerminar(
        entorno.db,
        id,
        { intentos: leido.intentos, enCursoEn: mas(leido.en_curso_en as Date, -HORA) },
        { reloj: relojFijo(mas(base, 2 * DIA)) },
      ),
    ).toBe(false);
    expect((await fila(id)).estado).toBe("en-curso");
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
    expect(
      await fallarPedidosSinTerminar(entorno.db, {
        trabajos: SIN_TRABAJOS_EN_LA_COLA,
        reloj: corte,
        senal: cortada.signal,
      }),
    ).toBe(0);
    await crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte }).manejar({
      ...contextoDeTarea(),
      senal: cortada.signal,
    });
    expect((await fila(ids[0] as string)).estado).toBe("en-curso");
    // Los 105 de esta prueba, más los en curso que dejaron las anteriores (ya superan el tiempo máximo).
    expect(
      await fallarPedidosSinTerminar(entorno.db, { trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: corte }),
    ).toBeGreaterThanOrEqual(105);
    const estados = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select("estado")
      .where("id", "in", ids)
      .execute();
    expect(estados.every((e) => e.estado === "fallido")).toBe(true);
  });
});
