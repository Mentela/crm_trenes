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
// - Un objeto de un dueño que crm_migrador no puede asumir (T1-152), p. ej. una tabla de una herramienta externa, se
//   saltea con un aviso y sin fallar: el paso corre después de aplicar las migraciones, y fallar dejaría `migrar` en
//   loop por algo que no es de la aplicación. No se le da nada al migrador ni se cambia ningún dueño; la exportación
//   completa lista esas tablas en el manifiesto (`excluidos.tablasSinPermiso`, exportacion.ts).
import type pg from "pg";

export const ROL_DE_EXPORTACION = "crm_exportacion";

/**
 * Lo que dice todo aviso o error de este paso: corre después de aplicar las migraciones, y quien opera no las tiene
 * que volver a correr a mano.
 */
export const AVISO_DE_MIGRACIONES_APLICADAS =
  "las migraciones quedaron aplicadas; lo que falló es solo el otorgamiento de lectura para la exportación (no las vuelvas a correr a mano)";

/** Un objeto salteado: el esquema (con `tabla: null`) o una tabla padre, y su dueño. */
export type ObjetoSalteado = { esquema: string; tabla: string | null; dueno: string };

/** Un grant pendiente sobre `objeto` y el rol dueño, que es quien lo otorga. */
type Otorgamiento = { objeto: ObjetoSalteado; sentencia: string };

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
      otorgamientos.push({
        objeto: { esquema: fila.esquema, tabla: null, dueno: fila.dueno_esquema },
        sentencia: `grant usage on schema ${esquema} to ${quien}`,
      });
    }
    if (fila.tabla && fila.dueno_tabla) {
      otorgamientos.push({
        objeto: { esquema: fila.esquema, tabla: fila.tabla, dueno: fila.dueno_tabla },
        sentencia: `grant select on table ${esquema}.${cliente.escapeIdentifier(fila.tabla)} to ${quien}`,
      });
    }
  }
  return otorgamientos;
}

function avisoDeSalteado({ esquema, tabla, dueno }: ObjetoSalteado, usuario: string, rol: string): string {
  const que = tabla
    ? `la tabla ${esquema}.${tabla}: su dueño ${dueno} no lo puede asumir ${usuario} (SET), así que ${rol} no la podrá leer`
    : `el esquema ${esquema}: su dueño ${dueno} no lo puede asumir ${usuario} (SET), así que ${rol} no podrá leer sus tablas`;
  return `Aviso: ${AVISO_DE_MIGRACIONES_APLICADAS}. Se salteó ${que}; la exportación completa la lista en su manifiesto (excluidos.tablasSinPermiso).`;
}

/**
 * Da a `rol` (por defecto crm_exportacion) USAGE en `esquemas` y SELECT en sus tablas padre, sin DML ni privilegios
 * por defecto. No hace nada si el rol no existe. Corre en una transacción propia con el cliente del migrador, que
 * otorga cada grant como el rol dueño del objeto (SET). Un objeto de un dueño que no puede asumir se saltea con un
 * aviso en `avisar` y el resto se otorga igual; devuelve lo salteado. Si la base falla, no otorga nada y lanza.
 */
export async function otorgarLecturaDeExportacion(
  cliente: pg.ClientBase,
  esquemas: string[],
  rol: string = ROL_DE_EXPORTACION,
  avisar: (aviso: string) => void = console.warn,
): Promise<ObjetoSalteado[]> {
  const { rows } = await cliente.query<{ hay: boolean }>(
    "select exists (select from pg_roles where rolname = $1) as hay",
    [rol],
  );
  if (!rows[0]?.hay) return [];

  const salteados: ObjetoSalteado[] = [];
  let usuario = "";
  await cliente.query("begin");
  try {
    const otorgamientos = await otorgamientosDe(cliente, esquemas, rol);
    // Qué dueños puede asumir: él mismo, o uno del que es miembro con SET.
    const { rows: asumibles } = await cliente.query<{ dueno: string; puede: boolean; usuario: string }>(
      `select d as dueno, current_user = d or pg_has_role(current_user, d, 'SET') as puede, current_user as usuario
         from unnest($1::text[]) d`,
      [[...new Set(otorgamientos.map((o) => o.objeto.dueno))]],
    );
    usuario = asumibles[0]?.usuario ?? "";
    const puede = new Map(asumibles.map((a) => [a.dueno, a.puede]));
    const porDueno = new Map<string, string[]>();
    for (const { objeto, sentencia } of otorgamientos) {
      if (!puede.get(objeto.dueno)) {
        salteados.push(objeto);
        continue;
      }
      porDueno.set(objeto.dueno, [...(porDueno.get(objeto.dueno) ?? []), sentencia]);
    }
    for (const [dueno, sentencias] of porDueno) {
      if (dueno !== usuario) await cliente.query(`set local role ${cliente.escapeIdentifier(dueno)}`);
      for (const sentencia of sentencias) await cliente.query(sentencia);
      await cliente.query("reset role");
    }
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  }
  for (const objeto of salteados) avisar(avisoDeSalteado(objeto, usuario, rol));
  return salteados;
}
