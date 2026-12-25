// Adaptador de pg-boss del puerto `TrabajosDeExportacion` de @crm/exportacion (T1-267; ADR 0009 §2): los estados de los
// trabajos `exportacion.completa` de un pedido. Con él, el barrido `exportacion.vencer-pedidos` no pasa a `fallido` un
// pedido que todavía tiene un intento por delante en la cola (técnico 9.2.6; REQ-PLA-011).
// Lee por la API de pg-boss con la credencial del worker (`crm_worker`, ADR 0018), sin SQL propio sobre `pgboss`.
import { TRABAJO_DE_EXPORTACION_COMPLETA } from "@crm/exportacion/contratos";
import type { EstadoDelTrabajo, TrabajosDeExportacion } from "@crm/exportacion/worker";
import type { PgBoss } from "pg-boss";

/** Lo que el adaptador usa de pg-boss. */
export type ColaDeTrabajos = Pick<PgBoss, "getQueue" | "findJobs">;

/** `findJobs` corta en 1000 filas por omisión, las más viejas primero: el trabajo vivo puede quedar en otra página. */
const TRABAJOS_POR_PAGINA = 1000;

/**
 * Devuelve los estados de **todos** los trabajos del pedido, del más viejo al más nuevo, página por página. Si pg-boss
 * falla, o borra entre dos páginas el trabajo del que sigue la siguiente, deja pasar el error y no devuelve una lista
 * parcial: el barrido no toca ese pedido y la próxima corrida vuelve a leer.
 *
 * `cola` se pide en cada consulta: la tarea se compone antes de que pg-boss arranque. `limite` es para los tests.
 */
export function crearTrabajosDelPedido(
  cola: () => ColaDeTrabajos,
  { limite = TRABAJOS_POR_PAGINA }: { limite?: number } = {},
): TrabajosDeExportacion {
  return {
    async estadosDelPedido(pedidoId) {
      const boss = cola();
      // Sin la cola no hay trabajos. Pasa fuera de producción, si falta la configuración de la exportación: el trabajo no
      // se registra, y `findJobs` lanzaría.
      if (!(await boss.getQueue(TRABAJO_DE_EXPORTACION_COMPLETA))) return [];
      const estados: EstadoDelTrabajo[] = [];
      let after: string | undefined;
      for (;;) {
        const pagina = await boss.findJobs(TRABAJO_DE_EXPORTACION_COMPLETA, {
          key: pedidoId,
          limit: limite,
          ...(after ? { after } : {}),
        });
        estados.push(...pagina.map((trabajo) => trabajo.state));
        after = pagina.at(-1)?.id;
        if (pagina.length < limite) return estados;
      }
    },
  };
}
