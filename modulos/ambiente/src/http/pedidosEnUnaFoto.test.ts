// T1-179: el filtro de vencidos de `listarPedidos` lee los plazos, la página, las respuestas y los documentos en una
// sola foto de la base (transacción de solo lectura REPEATABLE READ), contra PostgreSQL real. Un gancho de prueba (un
// plugin de Kysely sobre las dependencias) da de alta, por otra conexión, un pedido con un plazo nuevo justo después de
// la consulta de plazos y antes de la de la página.
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DependenciasDeLineaDeBase } from "../aplicacion/comun.ts";
import { leerPedido, listarPedidos, registrarPedido } from "../aplicacion/pedidos.ts";
import { type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

/** Hoy: jueves 20 de mayo de 2027, después de la TdP (1/3/2027). */
const HOY = "2027-05-20T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

type AltaDePedido = Parameters<typeof registrarPedido>[2];

const nuevoPedido = (cambios: Partial<AltaDePedido> = {}): AltaDePedido => ({
  recibidoEn: "2027-05-18T10:00:00-03:00",
  requirente: "Gerencia de Medio Ambiente de la AC",
  referencia: "NO-2027-179-APN",
  asunto: "Actas de las reuniones con vecinos del ramal C3",
  plazo: { cantidad: 10, unidad: "dias_habiles" },
  linea: "belgrano",
  ramal: "c3",
  ...cambios,
});

/**
 * Las dependencias del módulo con un gancho que corre `alta` (una sola vez, con las dependencias sin gancho, o sea por
 * otra conexión del pool) apenas termina la consulta de los plazos distintos del filtro de vencidos.
 */
function conAltaTrasLosPlazos(alta: () => Promise<unknown>): DependenciasDeLineaDeBase & { corrio: () => boolean } {
  const consultasDePlazos = new WeakSet<object>();
  let corrio = false;
  const gancho: KyselyPlugin = {
    transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
      // La de plazos es la única `select distinct` de `listarPedidos`.
      const { node } = args;
      if (node.kind === "SelectQueryNode" && node.frontModifiers?.some((m) => m.modifier === "Distinct")) {
        consultasDePlazos.add(args.queryId);
      }
      return args.node;
    },
    async transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
      if (!corrio && consultasDePlazos.has(args.queryId)) {
        corrio = true;
        await alta();
      }
      return args.result;
    },
  };
  return { ...entorno.dependencias, db: entorno.db.withPlugin(gancho), corrio: () => corrio };
}

describe("filtro de vencidos en una sola foto de la base", () => {
  it("REQ-AMB-017: un pedido vencido con un plazo nuevo, dado de alta entre la consulta de plazos y la de la página, no sale como no vencido", async () => {
    const usuario = concesionarioDe("t179-foto-sa");
    // Recibido el martes 18/5 con 10 hábiles: en curso hoy (jueves 20/5).
    const enCurso = await registrarPedido(entorno.dependencias, usuario, nuevoPedido());
    expect(enCurso.reloj.estado).toBe("en_curso");

    // Recibido el lunes 3/5 con 4 hábiles, un plazo que ningún otro pedido de la empresa tiene: vencido el 6/5.
    let tardio: string | null = null;
    const deps = conAltaTrasLosPlazos(async () => {
      tardio = (
        await registrarPedido(
          entorno.dependencias,
          usuario,
          nuevoPedido({ recibidoEn: "2027-05-03T10:00:00-03:00", plazo: { cantidad: 4, unidad: "dias_habiles" } }),
        )
      ).id;
    });

    const noVencidos = await listarPedidos(deps, usuario, { vencido: false });
    expect(deps.corrio()).toBe(true);
    expect(typeof tardio).toBe("string");
    // La página es de la misma foto que los plazos: el alta posterior no aparece, ni como «no vencido».
    expect(noVencidos.pedidos.map((p) => p.id)).toEqual([enCurso.id]);
    expect(noVencidos.pedidos.map((p) => p.reloj.estado)).toEqual(["en_curso"]);

    // Ya dado de alta, la próxima lectura lo ve vencido, y nunca entre los que no vencieron.
    const leido = await leerPedido(entorno.dependencias, usuario, tardio as unknown as string);
    expect(leido.reloj.estado).toBe("vencido");
    expect((await listarPedidos(entorno.dependencias, usuario, { vencido: true })).pedidos.map((p) => p.id)).toEqual([
      leido.id,
    ]);
    expect((await listarPedidos(entorno.dependencias, usuario, { vencido: false })).pedidos.map((p) => p.id)).toEqual([
      enCurso.id,
    ]);
  });

  it("REQ-AMB-017: con vencido=true, un pedido vencido con un plazo ya entre los límites, dado de alta entre la consulta de plazos y la de la página, no aparece en la página: sale de la foto de los plazos", async () => {
    const usuario = concesionarioDe("t179-foto-vencidos-sa");
    // Recibido el lunes 10/5 con 7 hábiles: vencido el 19/5.
    const plazoCompartido = { cantidad: 7, unidad: "dias_habiles" } as const;
    const vencido = await registrarPedido(
      entorno.dependencias,
      usuario,
      nuevoPedido({ recibidoEn: "2027-05-10T10:00:00-03:00", plazo: plazoCompartido }),
    );
    expect(vencido.reloj.estado).toBe("vencido");

    // T1-194: el alta concurrente usa el mismo plazo (7 hábiles), que ya está entre los límites de la consulta de
    // plazos, y vence antes (recibido el lunes 3/5: vencido el 12/5). Leído fuera de la foto de los plazos, la página lo
    // traería como vencido; en la misma foto, todavía no existe.
    let tardio: string | null = null;
    const deps = conAltaTrasLosPlazos(async () => {
      tardio = (
        await registrarPedido(
          entorno.dependencias,
          usuario,
          nuevoPedido({ recibidoEn: "2027-05-03T10:00:00-03:00", plazo: plazoCompartido }),
        )
      ).id;
    });
    const vencidos = await listarPedidos(deps, usuario, { vencido: true });
    expect(deps.corrio()).toBe(true);
    expect(typeof tardio).toBe("string");
    expect(vencidos.pedidos.map((p) => p.id)).toEqual([vencido.id]);
    expect(vencidos.pedidos.map((p) => p.reloj.estado)).toEqual(["vencido"]);

    // Ya dado de alta, la próxima lectura lo ve vencido, junto al otro.
    const leido = await leerPedido(entorno.dependencias, usuario, tardio as unknown as string);
    expect(leido.reloj.estado).toBe("vencido");
    expect(
      (await listarPedidos(entorno.dependencias, usuario, { vencido: true })).pedidos.map((p) => p.id).sort(),
    ).toEqual([vencido.id, leido.id].sort());
  });
});
