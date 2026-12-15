// Casos de uso del pedido de exportación completa (REQ-PLA-011; técnico 9.2.6; ADR 0016) contra PostgreSQL real
// (ADR 0006): cada escritura en una transacción que audita y, al aprobar, publica `exportacion.pedido-aprobado` en el
// outbox (ADR 0003); cuatro ojos en el caso de uso y en la base (plan/decisiones.md); dos aprobaciones en paralelo
// dejan una sola.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVENTOS_DE_EXPORTACION } from "../contratos.ts";
import { EMPRESA, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { aprobarPedido, leerPedido, listarPedidos, pedirExportacion, rechazarPedido } from "./index.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const MOTIVO = "Fin de la concesión: entrega a la CNRT";
const TIPO = EVENTOS_DE_EXPORTACION.pedidoAprobado.tipo;

const pedir = (usuario: Usuario = USUARIOS.ana) =>
  pedirExportacion(entorno.dependencias, usuario, { incluyeReservados: true, motivo: MOTIVO });

async function outboxDe(pedidoId: string) {
  const { rows } = await sql<{ tipo: string; version: number; datos: unknown }>`
    select tipo, version, datos from eventos.outbox where datos->>'pedidoId' = ${pedidoId} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows;
}

async function auditoriaDe(pedidoId: string) {
  const { rows } = await sql<{ actor: string; accion: string; antes: unknown; despues: unknown; registrado_en: Date }>`
    select actor, accion, antes, despues, registrado_en from auditoria.registro
     where recurso = ${`exportacion.pedido/${pedidoId}`} order by secuencia`.execute(entorno.db);
  return rows;
}

/** Cuántas filas hay en `exportacion.pedidos`, en la auditoría de los pedidos y en el outbox de exportación. */
async function registrosDePedidos() {
  const { rows } = await sql<{ pedidos: number; auditoria: number; outbox: number }>`
    select (select count(*)::int from exportacion.pedidos) as pedidos,
           (select count(*)::int from auditoria.registro where recurso like 'exportacion.pedido/%') as auditoria,
           (select count(*)::int from eventos.outbox where tipo = ${TIPO}) as outbox`.execute(entorno.dbDuena);
  return rows[0];
}

const estadoEnLaBase = async (id: string) =>
  (await entorno.db.selectFrom("exportacion.pedidos").select("estado").where("id", "=", id).executeTakeFirstOrThrow())
    .estado;

describe("pedir", () => {
  it("REQ-PLA-011: registra el pedido en `pedido` con alcance, reservados, motivo, quién y empresa del token, y lo audita sin publicar nada", async () => {
    const pedido = await pedir();
    expect(pedido).toMatchObject({
      alcance: "completa",
      incluyeReservados: true,
      motivo: MOTIVO,
      estado: "pedido",
      pedidoPor: USUARIOS.ana.id,
      resueltoPor: null,
      resueltoEn: null,
      motivoDeResolucion: null,
    });
    expect(pedido.pedidoEn).toEqual(expect.any(String));
    const fila = await entorno.db
      .selectFrom("exportacion.pedidos")
      .selectAll()
      .where("id", "=", pedido.id)
      .executeTakeFirstOrThrow();
    expect(fila).toMatchObject({ empresa_id: EMPRESA, pedido_por: USUARIOS.ana.id, estado: "pedido" });
    expect(await outboxDe(pedido.id)).toEqual([]);
    expect(await auditoriaDe(pedido.id)).toEqual([
      {
        actor: `usuario:${USUARIOS.ana.id}`,
        accion: "pedir",
        antes: null,
        despues: {
          pedidoId: pedido.id,
          empresaId: EMPRESA,
          alcance: "completa",
          incluyeReservados: true,
          motivo: MOTIVO,
        },
        registrado_en: expect.any(Date),
      },
    ]);
  });

  it("REQ-PLA-011: sin motivo o sin decir si incluye los reservados da 422 y no registra nada", async () => {
    const antes = await registrosDePedidos();
    await expect(pedirExportacion(entorno.dependencias, USUARIOS.ana, { motivo: "  " } as never)).rejects.toMatchObject(
      { codigo: "pedido-invalido", estado: 422 },
    );
    await expect(
      pedirExportacion(entorno.dependencias, USUARIOS.ana, { incluyeReservados: true, motivo: "  " }),
    ).rejects.toMatchObject({ codigo: "pedido-invalido", estado: 422 });
    await expect(pedirExportacion(entorno.dependencias, USUARIOS.ana, { motivo: MOTIVO })).rejects.toMatchObject({
      codigo: "pedido-invalido",
      estado: 422,
    });
    expect(await registrosDePedidos()).toEqual(antes);
  });
});

describe("quién puede (rol administracion, en el caso de uso)", () => {
  it("REQ-PLA-011: sin el rol administracion, o con un rol que no lo admite, cada caso de uso da 403", async () => {
    const pedido = await pedir();
    const sinPermiso: Usuario[] = [
      USUARIOS.concesionario,
      USUARIOS.soloAdministracion,
      // Aunque el token trajera el rol reservado (el verificador lo rechaza antes, T1-86), el caso de uso tampoco lo acepta.
      { ...USUARIOS.operador, roles: ["operador", "administracion"] },
      { ...USUARIOS.subcontratista, roles: ["subcontratista", "administracion"] },
      { ...USUARIOS.cnrt, roles: ["cnrt", "administracion"] },
    ];
    for (const usuario of sinPermiso) {
      const prohibido = expect.objectContaining({ estado: 403 });
      await expect(pedir(usuario), usuario.id).rejects.toEqual(prohibido);
      await expect(aprobarPedido(entorno.dependencias, usuario, pedido.id), usuario.id).rejects.toEqual(prohibido);
      await expect(
        rechazarPedido(entorno.dependencias, usuario, pedido.id, { motivo: "No" }),
        usuario.id,
      ).rejects.toEqual(prohibido);
      await expect(leerPedido(entorno.dependencias, usuario, pedido.id), usuario.id).rejects.toEqual(prohibido);
      await expect(listarPedidos(entorno.dependencias, usuario, {}), usuario.id).rejects.toEqual(prohibido);
    }
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
  });
});

describe("sub fuera de formato (T1-192)", () => {
  // Migración 0003: pedido_por y resuelto_por son el `sub` recortado, en minúsculas, con ^[a-z0-9][a-z0-9._:@-]*$ y a
  // lo sumo 255 caracteres. Uno que no lo cumple no llega a la base (donde el `check` daría 500): 403 en el caso de uso.
  const fueraDeFormato = ["U-Beto", " u-beto", "u-beto ", "u beto", "u/beto", "u-beto!", `u-${"b".repeat(254)}`];

  it("REQ-PLA-011: pedir, aprobar y rechazar con un sub con mayúsculas, espacios, caracteres fuera del patrón o de más de 255 caracteres dan 403 sin registrar, auditar ni publicar nada", async () => {
    const pedido = await pedir();
    const antes = await registrosDePedidos();
    for (const id of fueraDeFormato) {
      const usuario = { ...USUARIOS.beto, id };
      const fuera = expect.objectContaining({ codigo: "usuario-fuera-de-formato", estado: 403 });
      await expect(pedir(usuario), id).rejects.toEqual(fuera);
      await expect(aprobarPedido(entorno.dependencias, usuario, pedido.id), id).rejects.toEqual(fuera);
      await expect(
        rechazarPedido(entorno.dependencias, usuario, pedido.id, { motivo: "No corresponde" }),
        id,
      ).rejects.toEqual(fuera);
    }
    expect(await registrosDePedidos()).toEqual(antes);
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
    expect(await outboxDe(pedido.id)).toEqual([]);
    expect((await auditoriaDe(pedido.id)).map((r) => r.accion)).toEqual(["pedir"]);
  });
});

describe("aprobar", () => {
  it("REQ-PLA-011: otra persona de la misma empresa aprueba: queda aprobado, auditado y con exactamente una fila en el outbox con { pedidoId }", async () => {
    const pedido = await pedir();
    const aprobado = await aprobarPedido(entorno.dependencias, USUARIOS.beto, pedido.id);
    expect(aprobado).toMatchObject({
      id: pedido.id,
      estado: "aprobado",
      pedidoPor: USUARIOS.ana.id,
      resueltoPor: USUARIOS.beto.id,
      resueltoEn: expect.any(String),
      motivoDeResolucion: null,
    });
    expect(await outboxDe(pedido.id)).toEqual([{ tipo: TIPO, version: 1, datos: { pedidoId: pedido.id } }]);
    const auditoria = await auditoriaDe(pedido.id);
    expect(auditoria.map((r) => r.accion)).toEqual(["pedir", "aprobar"]);
    expect(auditoria[1]).toMatchObject({
      actor: `usuario:${USUARIOS.beto.id}`,
      antes: { estado: "pedido" },
      despues: { pedidoId: pedido.id, empresaId: EMPRESA, estado: "aprobado", resueltoPor: USUARIOS.beto.id },
    });
  });

  it("REQ-PLA-011: quien pidió no aprueba ni rechaza el propio (403), ni con una variante del id en mayúsculas o con espacios", async () => {
    const pedido = await pedir();
    const variantes = [USUARIOS.ana.id, USUARIOS.ana.id.toUpperCase(), ` ${USUARIOS.ana.id} `, " U-Ana"];
    for (const id of variantes) {
      const mismo = { ...USUARIOS.ana, id };
      await expect(aprobarPedido(entorno.dependencias, mismo, pedido.id), id).rejects.toMatchObject({
        codigo: "cuatro-ojos",
        estado: 403,
      });
      await expect(rechazarPedido(entorno.dependencias, mismo, pedido.id, { motivo: "No" }), id).rejects.toMatchObject({
        codigo: "cuatro-ojos",
        estado: 403,
      });
    }
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
    expect(await outboxDe(pedido.id)).toEqual([]);
    expect((await auditoriaDe(pedido.id)).map((r) => r.accion)).toEqual(["pedir"]);
  });

  it("REQ-PLA-011: aprobar el propio por SQL directo también falla (el trigger de la base, aun con variantes del id)", async () => {
    const pedido = await pedir();
    for (const resueltoPor of [USUARIOS.ana.id, "U-ANA", " u-ana"]) {
      await expect(
        sql`update exportacion.pedidos set estado = 'aprobado', resuelto_por = ${resueltoPor},
              resuelto_por_empresa = ${EMPRESA}, resuelto_en = now() where id = ${pedido.id}`.execute(entorno.db),
        resueltoPor,
      ).rejects.toMatchObject({ code: "42501" });
    }
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
  });

  it("REQ-PLA-011: un administrador de otra empresa no lo ve: 404 al aprobar, rechazar o leer", async () => {
    const pedido = await pedir();
    const noEncontrado = expect.objectContaining({ codigo: "no-encontrado", estado: 404 });
    await expect(aprobarPedido(entorno.dependencias, USUARIOS.otraEmpresa, pedido.id)).rejects.toEqual(noEncontrado);
    await expect(
      rechazarPedido(entorno.dependencias, USUARIOS.otraEmpresa, pedido.id, { motivo: "No" }),
    ).rejects.toEqual(noEncontrado);
    await expect(leerPedido(entorno.dependencias, USUARIOS.otraEmpresa, pedido.id)).rejects.toEqual(noEncontrado);
    const { pedidos } = await listarPedidos(entorno.dependencias, USUARIOS.otraEmpresa, {});
    expect(pedidos.map((p) => p.id)).not.toContain(pedido.id);
    // El mismo 404 que un id que no existe.
    await expect(
      aprobarPedido(entorno.dependencias, USUARIOS.beto, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toEqual(noEncontrado);
  });

  it("REQ-PLA-011: un pedido que ya no está en `pedido` da 409 al aprobar o rechazar, sin publicar otra vez", async () => {
    const pedido = await pedir();
    await aprobarPedido(entorno.dependencias, USUARIOS.beto, pedido.id);
    await expect(aprobarPedido(entorno.dependencias, USUARIOS.carla, pedido.id)).rejects.toMatchObject({
      estado: 409,
    });
    await expect(
      rechazarPedido(entorno.dependencias, USUARIOS.carla, pedido.id, { motivo: "Tarde" }),
    ).rejects.toMatchObject({ estado: 409 });
    expect(await outboxDe(pedido.id)).toHaveLength(1);
  });

  it("REQ-PLA-011: si la transacción falla después de publicar (error en la auditoría), no queda ni el aprobado ni la fila del outbox", async () => {
    const pedido = await pedir();
    // Error inyectado: la auditoría de esta aprobación falla, después del update y de publicar.
    await sql
      .raw(
        `create function public.falla_inyectada() returns trigger language plpgsql as $$
         begin
           if new.recurso = 'exportacion.pedido/${pedido.id}' and new.accion = 'aprobar' then
             raise exception 'falla inyectada en la auditoría';
           end if;
           return new;
         end $$;
         create trigger falla_inyectada before insert on auditoria.registro
           for each row execute function public.falla_inyectada();`,
      )
      .execute(entorno.dbDuena);
    try {
      await expect(aprobarPedido(entorno.dependencias, USUARIOS.beto, pedido.id)).rejects.toThrow(
        "falla inyectada en la auditoría",
      );
    } finally {
      await sql
        .raw("drop trigger falla_inyectada on auditoria.registro; drop function public.falla_inyectada();")
        .execute(entorno.dbDuena);
    }
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
    expect(await outboxDe(pedido.id)).toEqual([]);
    // Y se puede aprobar después: la falla no dejó nada a medias.
    await aprobarPedido(entorno.dependencias, USUARIOS.beto, pedido.id);
    expect(await outboxDe(pedido.id)).toHaveLength(1);
  });

  it("REQ-PLA-011: dos aprobaciones en paralelo de dos administradores distintos dejan una sola aprobación y una sola fila en el outbox; la otra da 409", async () => {
    const pedido = await pedir();
    const resultados = await Promise.allSettled([
      aprobarPedido(entorno.dependencias, USUARIOS.beto, pedido.id),
      aprobarPedido(entorno.dependencias, USUARIOS.carla, pedido.id),
    ]);
    const cumplidas = resultados.filter((r) => r.status === "fulfilled");
    const rechazadas = resultados.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(cumplidas).toHaveLength(1);
    expect(rechazadas).toHaveLength(1);
    expect(rechazadas[0]?.reason).toMatchObject({ estado: 409 });
    expect(await outboxDe(pedido.id)).toEqual([{ tipo: TIPO, version: 1, datos: { pedidoId: pedido.id } }]);
    expect((await auditoriaDe(pedido.id)).map((r) => r.accion)).toEqual(["pedir", "aprobar"]);
  });
});

describe("rechazar", () => {
  it("REQ-PLA-011: otra persona rechaza con motivo: queda rechazado, auditado y sin publicar nada", async () => {
    const pedido = await pedir();
    const rechazado = await rechazarPedido(entorno.dependencias, USUARIOS.beto, pedido.id, {
      motivo: "  No corresponde todavía ",
    });
    expect(rechazado).toMatchObject({
      estado: "rechazado",
      resueltoPor: USUARIOS.beto.id,
      motivoDeResolucion: "No corresponde todavía",
    });
    expect(await outboxDe(pedido.id)).toEqual([]);
    const auditoria = await auditoriaDe(pedido.id);
    expect(auditoria.map((r) => r.accion)).toEqual(["pedir", "rechazar"]);
    expect(auditoria[1]).toMatchObject({
      actor: `usuario:${USUARIOS.beto.id}`,
      despues: { pedidoId: pedido.id, empresaId: EMPRESA, estado: "rechazado", motivo: "No corresponde todavía" },
    });
  });

  it("REQ-PLA-011: el rechazo sin motivo da 422 y el pedido sigue pendiente", async () => {
    const pedido = await pedir();
    await expect(
      rechazarPedido(entorno.dependencias, USUARIOS.beto, pedido.id, { motivo: "   " }),
    ).rejects.toMatchObject({ codigo: "motivo-obligatorio", estado: 422 });
    expect(await estadoEnLaBase(pedido.id)).toBe("pedido");
  });
});

describe("leer y listar", () => {
  it("REQ-PLA-011: otra persona con el rol lista los pendientes de su empresa y lee el pedido completo antes de aprobar", async () => {
    const pendiente = await pedir();
    const aprobado = await pedir();
    await aprobarPedido(entorno.dependencias, USUARIOS.beto, aprobado.id);
    const ajeno = await pedir(USUARIOS.otraEmpresa);

    const ids: string[] = [];
    let despuesDe: string | undefined;
    do {
      const pagina = await listarPedidos(entorno.dependencias, USUARIOS.beto, {
        estado: "pedido",
        limite: 2,
        despuesDe,
      });
      expect(pagina.pedidos.length).toBeLessThanOrEqual(2);
      expect(pagina.pedidos.every((p) => p.estado === "pedido")).toBe(true);
      ids.push(...pagina.pedidos.map((p) => p.id));
      despuesDe = pagina.siguiente ?? undefined;
    } while (despuesDe);
    expect(ids).toContain(pendiente.id);
    expect(ids).not.toContain(aprobado.id);
    expect(ids).not.toContain(ajeno.id);
    expect([...ids].sort()).toEqual(ids);

    const leido = await leerPedido(entorno.dependencias, USUARIOS.beto, pendiente.id);
    expect(leido).toEqual({
      id: pendiente.id,
      alcance: "completa",
      incluyeReservados: true,
      motivo: MOTIVO,
      estado: "pedido",
      pedidoPor: USUARIOS.ana.id,
      pedidoEn: pendiente.pedidoEn,
      resueltoPor: null,
      resueltoEn: null,
      motivoDeResolucion: null,
      motivoDeFalla: null,
      venceEl: null,
    });
  });

  it("REQ-PLA-011: quien pidió consulta el estado y quién lo resolvió, también rechazado con su motivo y fallido con el suyo", async () => {
    const rechazado = await pedir();
    await rechazarPedido(entorno.dependencias, USUARIOS.beto, rechazado.id, { motivo: "No corresponde" });
    expect(await leerPedido(entorno.dependencias, USUARIOS.ana, rechazado.id)).toMatchObject({
      estado: "rechazado",
      resueltoPor: USUARIOS.beto.id,
      motivoDeResolucion: "No corresponde",
    });

    const fallido = await pedir();
    await aprobarPedido(entorno.dependencias, USUARIOS.carla, fallido.id);
    // El avance del trabajo es de T1-149: acá se simula por SQL, como lo dejaría el worker.
    await sql`update exportacion.pedidos set estado = 'fallido', motivo_de_falla = 'Sin espacio en el almacén',
                fallido_en = now() where id = ${fallido.id}`.execute(entorno.db);
    expect(await leerPedido(entorno.dependencias, USUARIOS.ana, fallido.id)).toMatchObject({
      estado: "fallido",
      resueltoPor: USUARIOS.carla.id,
      motivoDeFalla: "Sin espacio en el almacén",
    });
  });

  it("REQ-PLA-011: el estado del listado es uno de los del pedido; otro valor da 422", async () => {
    await expect(
      listarPedidos(entorno.dependencias, USUARIOS.beto, { estado: "borrado" as never }),
    ).rejects.toMatchObject({ estado: 422 });
  });
});
