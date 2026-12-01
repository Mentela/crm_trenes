// Lectura completa para la entrega del final de la concesión (técnico 9.2.6; REQ-PLA-011; ADR 0015 opción A, T1-124).
// `crm_exportacion` lee todas las tablas de la aplicación, incluida la auditoría, y no escribe nada; lo usa solo el
// worker con DATABASE_URL_EXPORTACION. crm_app no cambia (ADR 0011).
//
// No es un archivo de migración: uno de `plataforma/db` correría antes que los esquemas que otorga. Es un paso del
// migrador que corre en cada `migrar`, después de aplicar todas las fuentes y solo si el rol existe (las migraciones no
// crean roles: lo crean infra/ y, en las bases de prueba, rolesDePrueba.ts):
// - USAGE en cada esquema migrado y SELECT en sus tablas padre (`relkind in ('r','p') and not relispartition`, lo que
//   lee `exportarEsquemaCompleto`); las particiones se leen por la padre.
// - Cada grant lo da el dueño del objeto (`set local role`): en `auditoria` es crm_auditoria, del que crm_migrador es
//   miembro con SET. Así quedan grants explícitos en auditoria.registro y auditoria.cabeza.
// - Ningún `alter default privileges`: uno sin `in schema` alcanzaría a las tablas que crm_migrador crea en `auditoria`
//   antes de pasarlas a crm_auditoria (ADR 0011). Lo que se cree entre dos corridas lo cubre este paso, que se repite.
import type pg from "pg";

export const ROL_DE_EXPORTACION = "crm_exportacion";

/** Un grant pendiente y el rol dueño del objeto, que es quien lo otorga. */
type Otorgamiento = { dueno: string; sentencia: string };

type Fila = { esquema: string; dueno_esquema: string; tabla: string | null; dueno_tabla: string | null };

/** Arma los grants a `rol` sobre los esquemas existentes de `esquemas` y sus tablas padre. */
async function otorgamientosDe(cliente: pg.ClientBase, esquemas: string[], rol: string): Promise<Otorgamiento[]> {
  const { rows } = await cliente.query<Fila>(
    `select n.nspname as esquema, pg_get_userbyid(n.nspowner) as dueno_esquema,
            c.relname as tabla, pg_get_userbyid(c.relowner) as dueno_tabla
       from pg_namespace n
       left join pg_class c
         on c.relnamespace = n.oid and c.relkind in ('r', 'p') and not c.relispartition
      where n.nspname = any($1)
      order by n.nspname, c.relname`,
    [esquemas],
  );
  const quien = cliente.escapeIdentifier(rol);
  const otorgamientos: Otorgamiento[] = [];
  const vistos = new Set<string>();
  for (const fila of rows) {
    const esquema = cliente.escapeIdentifier(fila.esquema);
    if (!vistos.has(fila.esquema)) {
      vistos.add(fila.esquema);
      otorgamientos.push({ dueno: fila.dueno_esquema, sentencia: `grant usage on schema ${esquema} to ${quien}` });
    }
    if (fila.tabla && fila.dueno_tabla) {
      otorgamientos.push({
        dueno: fila.dueno_tabla,
        sentencia: `grant select on table ${esquema}.${cliente.escapeIdentifier(fila.tabla)} to ${quien}`,
      });
    }
  }
  return otorgamientos;
}

/**
 * Da a `rol` (por defecto crm_exportacion) USAGE en `esquemas` y SELECT en sus tablas padre, sin DML ni privilegios
 * por defecto. No hace nada si el rol no existe. Corre en una transacción propia con el cliente del migrador, que
 * tiene que poder asumir (SET) el rol dueño de cada objeto; si no puede, falla sin otorgar nada.
 */
export async function otorgarLecturaDeExportacion(
  cliente: pg.ClientBase,
  esquemas: string[],
  rol: string = ROL_DE_EXPORTACION,
): Promise<void> {
  const { rows } = await cliente.query<{ hay: boolean }>(
    "select exists (select from pg_roles where rolname = $1) as hay",
    [rol],
  );
  if (!rows[0]?.hay) return;

  await cliente.query("begin");
  try {
    const porDueno = new Map<string, string[]>();
    for (const { dueno, sentencia } of await otorgamientosDe(cliente, esquemas, rol)) {
      porDueno.set(dueno, [...(porDueno.get(dueno) ?? []), sentencia]);
    }
    for (const [dueno, sentencias] of porDueno) {
      const { rows: puede } = await cliente.query<{ yo: boolean; set: boolean }>(
        "select current_user = $1 as yo, pg_has_role(current_user, $1, 'SET') as set",
        [dueno],
      );
      if (!puede[0]?.yo) {
        if (!puede[0]?.set) {
          throw new Error(`no puede otorgar como ${dueno}, dueño de objetos de ${esquemas.join(", ")}`);
        }
        await cliente.query(`set local role ${cliente.escapeIdentifier(dueno)}`);
      }
      for (const sentencia of sentencias) await cliente.query(sentencia);
      await cliente.query("reset role");
    }
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  }
}
