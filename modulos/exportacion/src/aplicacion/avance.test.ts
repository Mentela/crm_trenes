// Avance del pedido de exportación por el trabajo de `apps/worker` (T1-149; REQ-PLA-011; técnico 9.2.6; ADR 0016)
// contra PostgreSQL real (ADR 0006): cada caso de uso en una transacción que audita; fallido solo desde aprobado o en
// curso; `marcarVencido` idempotente por `update` condicional; la tarea programada `exportacion.vencer-pedidos` con el
// reloj inyectado. REQ-PLA-011 sigue en curso: lo cierra T1-61 con su test de punta a punta.

import { type Kysely, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Entorno,
  instanteBaseDePrueba,
  prepararEntorno,
  SIN_TRABAJOS_EN_LA_COLA,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { crearTareaDeVencimiento, tareas } from "../worker.ts";
import {
  aprobarPedido,
  cargarPedidoParaExportar,
  marcarEnCurso,
  marcarFallido,
  marcarListo,
  marcarVencido,
  pedirExportacion,
  rechazarPedido,
  vencerPedidos,
} from "./index.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
  AHORA = await instanteBaseDePrueba(entorno.db);
});

afterAll(() => entorno?.cerrar());

/** Relativo a la fecha real de la base (T1-272): se fija en `beforeAll`. */
let AHORA: Date;
const reloj = () => relojFijo(AHORA);
const HORA = 60 * 60 * 1000;
const ACTOR = "sistema:exportacion.completa";

async function pedido(): Promise<string> {
  return (
    await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
      incluyeReservados: true,
      motivo: "Fin de la concesión",
    })
  ).id;
}

async function aprobado(): Promise<string> {
  const id = await pedido();
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  return id;
}

async function enCurso(): Promise<string> {
  const id = await aprobado();
  await marcarEnCurso(entorno.db, id, { reloj: reloj() });
  return id;
}

const archivo = (venceEl: Date) => ({
  clave: "exportaciones/concesion.tar",
  version: "v-1",
  manifiesto: { archivos: [{ nombre: "sucesos.csv", sha256: "abc" }] },
  venceEl,
});

async function listo(venceEl = new Date(AHORA.getTime() + 24 * HORA)): Promise<string> {
  const id = await enCurso();
  await marcarListo(entorno.db, id, archivo(venceEl), { reloj: reloj() });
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

const accionesDe = async (id: string) => (await auditoriaDe(id)).map((r) => r.accion);

describe("cargarPedidoParaExportar", () => {
  it("REQ-PLA-011: devuelve un pedido aprobado por otra persona y deja constancia de que el trabajo lo tomó", async () => {
    const id = await aprobado();
    const cargado = await cargarPedidoParaExportar(entorno.db, id);
    expect(cargado).toMatchObject({
      id,
      estado: "aprobado",
      pedidoPor: USUARIOS.ana.id,
      resueltoPor: USUARIOS.beto.id,
      incluyeReservados: true,
      alcance: "completa",
      intentos: 0,
    });
    expect((await auditoriaDe(id)).at(-1)).toMatchObject({
      actor: ACTOR,
      accion: "cargar-para-exportar",
      despues: { pedidoId: id, estado: "aprobado" },
    });
  });

  it("REQ-PLA-011: un reintento sobre un pedido en curso también se carga", async () => {
    const id = await enCurso();
    expect(await cargarPedidoParaExportar(entorno.db, id)).toMatchObject({ estado: "en-curso", intentos: 1 });
  });

  it("REQ-PLA-011: un pedido `pedido` o `rechazado` no se carga para exportar: error con motivo, registrado en la auditoría", async () => {
    const sinAprobar = await pedido();
    const rechazado = await pedido();
    await rechazarPedido(entorno.dependencias, USUARIOS.beto, rechazado, { motivo: "Todavía no" });
    for (const [id, motivo] of [
      [sinAprobar, "sin-aprobar"],
      [rechazado, "rechazado"],
    ] as const) {
      await expect(cargarPedidoParaExportar(entorno.db, id)).rejects.toMatchObject({
        codigo: "pedido-no-exportable",
        estado: 409,
        motivo,
      });
      expect((await auditoriaDe(id)).at(-1)).toMatchObject({
        actor: ACTOR,
        accion: "no-exportar",
        despues: { pedidoId: id, motivo },
      });
    }
    expect((await fila(sinAprobar)).estado).toBe("pedido");
    expect((await fila(rechazado)).estado).toBe("rechazado");
  });

  it("REQ-PLA-011: un pedido ya entregado no se vuelve a exportar", async () => {
    const id = await listo();
    await expect(cargarPedidoParaExportar(entorno.db, id)).rejects.toMatchObject({ motivo: "ya-terminado:listo" });
  });

  it("REQ-PLA-011: un id que no existe da 404", async () => {
    await expect(cargarPedidoParaExportar(entorno.db, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({
      estado: 404,
    });
  });
});

describe("marcarEnCurso", () => {
  it("REQ-PLA-011: pasa un pedido aprobado a en curso con un intento, auditado", async () => {
    const id = await aprobado();
    await marcarEnCurso(entorno.db, id, { reloj: reloj() });
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 1, en_curso_en: AHORA });
    expect((await auditoriaDe(id)).at(-1)).toMatchObject({
      actor: ACTOR,
      accion: "iniciar",
      antes: { estado: "aprobado", intentos: 0 },
      despues: { pedidoId: id, estado: "en-curso", intentos: 1 },
    });
  });

  it("REQ-PLA-011: un reintento suma un intento sin cambiar de estado", async () => {
    const id = await enCurso();
    await marcarEnCurso(entorno.db, id, { reloj: relojFijo(new Date(AHORA.getTime() + HORA)) });
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 2 });
    expect(await accionesDe(id)).toEqual(["pedir", "aprobar", "iniciar", "iniciar"]);
  });

  it("REQ-PLA-011: un reintento con un reloj atrasado no atrasa la fecha del último intento", async () => {
    const id = await enCurso();
    await marcarEnCurso(entorno.db, id, { reloj: relojFijo(new Date(AHORA.getTime() - HORA)) });
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 2, en_curso_en: AHORA });
  });

  it("REQ-PLA-011: un pedido sin aprobar o ya entregado no entra en curso (409) y no cambia", async () => {
    for (const id of [await pedido(), await listo()]) {
      const antes = await fila(id);
      await expect(marcarEnCurso(entorno.db, id, { reloj: reloj() })).rejects.toMatchObject({ estado: 409 });
      expect(await fila(id)).toEqual(antes);
    }
  });
});

describe("marcarListo", () => {
  it("REQ-PLA-011: guarda clave, versión, manifiesto y `venceEl`, auditado", async () => {
    const venceEl = new Date(AHORA.getTime() + 7 * 24 * HORA);
    const id = await listo(venceEl);
    expect(await fila(id)).toMatchObject({
      estado: "listo",
      clave: "exportaciones/concesion.tar",
      version: "v-1",
      vence_el: venceEl,
      manifiesto: { archivos: [{ nombre: "sucesos.csv", sha256: "abc" }] },
      listo_en: AHORA,
    });
    expect((await auditoriaDe(id)).at(-1)).toMatchObject({
      actor: ACTOR,
      accion: "entregar",
      antes: { estado: "en-curso" },
      despues: {
        pedidoId: id,
        estado: "listo",
        clave: "exportaciones/concesion.tar",
        version: "v-1",
        venceEl: venceEl.toISOString(),
      },
    });
  });

  it("REQ-PLA-011: sin manifiesto o sin `venceEl` falla con 422 y el pedido sigue en curso", async () => {
    const id = await enCurso();
    const completo = archivo(new Date(AHORA.getTime() + HORA));
    for (const incompleto of [
      { ...completo, manifiesto: undefined },
      { ...completo, venceEl: undefined },
    ]) {
      await expect(marcarListo(entorno.db, id, incompleto, { reloj: reloj() })).rejects.toMatchObject({
        codigo: "archivo-incompleto",
        estado: 422,
      });
    }
    expect(await fila(id)).toMatchObject({ estado: "en-curso", clave: null, manifiesto: null });
  });

  it("REQ-PLA-011: un pedido aprobado que no entró en curso no queda listo (409)", async () => {
    const id = await aprobado();
    await expect(
      marcarListo(entorno.db, id, archivo(new Date(AHORA.getTime() + HORA)), { reloj: reloj() }),
    ).rejects.toMatchObject({ estado: 409 });
    expect((await fila(id)).estado).toBe("aprobado");
  });
});

describe("marcarFallido: solo desde aprobado o en curso", () => {
  it("REQ-PLA-011: sobre un pedido `aprobado` y sobre uno `en-curso` lo deja `fallido` con su motivo, auditado", async () => {
    for (const id of [await aprobado(), await enCurso()]) {
      const estadoAnterior = (await fila(id)).estado;
      await marcarFallido(entorno.db, id, "  Sin espacio en el almacén ", { reloj: reloj() });
      expect(await fila(id)).toMatchObject({
        estado: "fallido",
        motivo_de_falla: "Sin espacio en el almacén",
        fallido_en: AHORA,
      });
      expect((await auditoriaDe(id)).at(-1)).toMatchObject({
        actor: ACTOR,
        accion: "fallar",
        antes: { estado: estadoAnterior },
        despues: { pedidoId: id, estado: "fallido", motivoDeFalla: "Sin espacio en el almacén" },
      });
    }
  });

  it("REQ-PLA-011: sobre uno `pedido`, `rechazado`, `listo` o `vencido` falla con un ErrorDeDominio y el pedido sigue igual", async () => {
    const rechazado = await pedido();
    await rechazarPedido(entorno.dependencias, USUARIOS.beto, rechazado, { motivo: "Todavía no" });
    const vencido = await listo(new Date(AHORA.getTime() + HORA));
    await marcarVencido(entorno.db, vencido, { reloj: relojFijo(new Date(AHORA.getTime() + 2 * HORA)) });
    for (const id of [await pedido(), rechazado, await listo(), vencido]) {
      const antes = await fila(id);
      const acciones = await accionesDe(id);
      await expect(marcarFallido(entorno.db, id, "Sin espacio", { reloj: reloj() })).rejects.toMatchObject({
        name: "ErrorDeDominio",
        codigo: "transicion-invalida",
        estado: 409,
      });
      expect(await fila(id)).toEqual(antes);
      expect(await accionesDe(id)).toEqual(acciones);
    }
  });

  it("REQ-PLA-011: sobre uno `pedido` o `rechazado`, también por SQL directo contra el trigger, falla", async () => {
    const sinAprobar = await pedido();
    const rechazado = await pedido();
    await rechazarPedido(entorno.dependencias, USUARIOS.beto, rechazado, { motivo: "Todavía no" });
    for (const id of [sinAprobar, rechazado]) {
      await expect(
        entorno.base.poolApp.query(
          `update exportacion.pedidos set estado = 'fallido', motivo_de_falla = 'x', fallido_en = now() where id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
    expect((await fila(sinAprobar)).estado).toBe("pedido");
    expect((await fila(rechazado)).estado).toBe("rechazado");
  });

  it("REQ-PLA-011: sin motivo falla con 422 y el pedido no cambia", async () => {
    const id = await enCurso();
    await expect(marcarFallido(entorno.db, id, "  ", { reloj: reloj() })).rejects.toMatchObject({
      codigo: "motivo-obligatorio",
      estado: 422,
    });
    expect((await fila(id)).estado).toBe("en-curso");
  });
});

describe("marcarVencido", () => {
  it("REQ-PLA-011: `listo` → `vencido` pasa, auditado, y `vencido` → `listo` falla", async () => {
    const id = await listo(new Date(AHORA.getTime() + HORA));
    const despues = relojFijo(new Date(AHORA.getTime() + HORA));
    expect(await marcarVencido(entorno.db, id, { reloj: despues })).toBe(true);
    expect(await fila(id)).toMatchObject({ estado: "vencido", vencido_en: despues.ahora() });
    expect((await auditoriaDe(id)).at(-1)).toMatchObject({
      actor: ACTOR,
      accion: "vencer",
      antes: { estado: "listo" },
      despues: { pedidoId: id, estado: "vencido" },
    });
    await expect(
      marcarListo(entorno.db, id, archivo(new Date(AHORA.getTime() + 2 * HORA)), { reloj: despues }),
    ).rejects.toMatchObject({ estado: 409 });
    expect((await fila(id)).estado).toBe("vencido");
  });

  it("REQ-PLA-011: es idempotente: sobre uno ya vencido o que todavía no vence termina sin error y sin auditar", async () => {
    const id = await listo(new Date(AHORA.getTime() + HORA));
    expect(await marcarVencido(entorno.db, id, { reloj: reloj() })).toBe(false);
    expect((await fila(id)).estado).toBe("listo");
    const despues = relojFijo(new Date(AHORA.getTime() + HORA));
    expect(await marcarVencido(entorno.db, id, { reloj: despues })).toBe(true);
    expect(await marcarVencido(entorno.db, id, { reloj: despues })).toBe(false);
    expect((await accionesDe(id)).filter((a) => a === "vencer")).toHaveLength(1);
  });

  it("REQ-PLA-011: recibe la transacción del llamador: si el llamador revierte, el vencimiento y su auditoría también", async () => {
    const id = await listo(new Date(AHORA.getTime() + HORA));
    const despues = relojFijo(new Date(AHORA.getTime() + HORA));
    await expect(
      entorno.db.transaction().execute(async (trx) => {
        expect(await marcarVencido(trx, id, { reloj: despues })).toBe(true);
        throw new Error("el llamador revierte");
      }),
    ).rejects.toThrow("el llamador revierte");
    expect((await fila(id)).estado).toBe("listo");
    expect(await accionesDe(id)).not.toContain("vencer");
  });
});

describe("tarea programada exportacion.vencer-pedidos", () => {
  it("REQ-PLA-011: es diaria, con la zona horaria por omisión del worker, y se arma solo con el puerto de la cola", () => {
    expect(tareas).toEqual([]);
    const tarea = crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA });
    expect(tarea.nombre).toBe("exportacion.vencer-pedidos");
    expect(tarea.cron).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    expect(tarea.zonaHoraria).toBeUndefined();
  });

  it("REQ-PLA-011: en instante: vence_el igual a ahora y un instante antes pasan a `vencido`; un instante después sigue `listo`; dos corridas dan lo mismo", async () => {
    const corte = new Date(AHORA.getTime() + 5 * HORA);
    const igual = await listo(corte);
    const antes = await listo(new Date(corte.getTime() - 1));
    const despues = await listo(new Date(corte.getTime() + 1));
    const tarea = crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA, reloj: relojFijo(corte) });
    const db = entorno.db as unknown as Kysely<object>;
    const contexto = { trabajoId: "prueba", db, senal: new AbortController().signal };
    await tarea.manejar(contexto);
    const estados = async () => [(await fila(igual)).estado, (await fila(antes)).estado, (await fila(despues)).estado];
    expect(await estados()).toEqual(["vencido", "vencido", "listo"]);
    const vencimientos = async () =>
      [...(await auditoriaDe(igual)), ...(await auditoriaDe(antes)), ...(await auditoriaDe(despues))].filter(
        (r) => r.accion === "vencer",
      );
    expect(await vencimientos()).toHaveLength(2);
    expect((await vencimientos())[0]?.actor).toBe("sistema:exportacion.vencer-pedidos");
    await tarea.manejar(contexto);
    expect(await estados()).toEqual(["vencido", "vencido", "listo"]);
    expect(await vencimientos()).toHaveLength(2);
  });

  it("REQ-PLA-011: `vencerPedidos` devuelve cuántos venció y respeta la señal de corte", async () => {
    const corte = new Date(AHORA.getTime() + 9 * HORA);
    const id = await listo(new Date(corte.getTime() - 1));
    const cortada = new AbortController();
    cortada.abort();
    expect(await vencerPedidos(entorno.db, { reloj: relojFijo(corte), senal: cortada.signal })).toBe(0);
    expect((await fila(id)).estado).toBe("listo");
    expect(await vencerPedidos(entorno.db, { reloj: relojFijo(corte) })).toBeGreaterThanOrEqual(1);
    expect((await fila(id)).estado).toBe("vencido");
  });

  it("REQ-PLA-011: la tarea y la descarga a la vez sobre el mismo pedido vencido dejan una sola transición y una sola auditoría", async () => {
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const corte = new Date(AHORA.getTime() + (20 + vuelta) * HORA);
      const id = await listo(new Date(corte.getTime() - 1));
      // Dos conexiones: la tarea barre con su reloj y la descarga vence el mismo pedido con el suyo.
      const resultados = await Promise.all([
        vencerPedidos(entorno.db, { reloj: relojFijo(corte) }),
        marcarVencido(entorno.db, id, { reloj: relojFijo(corte), actor: `usuario:${USUARIOS.ana.id}` }),
      ]);
      expect(resultados).toBeDefined();
      expect((await fila(id)).estado).toBe("vencido");
      expect((await accionesDe(id)).filter((a) => a === "vencer")).toHaveLength(1);
    }
  });
});
