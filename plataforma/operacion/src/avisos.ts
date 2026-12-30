// Avisos para quien opera el sistema (ADR 0024 y sus enmiendas; T1-570). Cada función escribe y audita en una misma
// transacción, la del llamador si `db` ya es una. La función que audita es la de `@crm/auditoria` y la pasa quien llama,
// como en `@crm/red`: la auditoría lleva el tipo y el id, nunca la máquina ni la ruta, porque la cadena no se puede
// corregir (punto 8). No se publica ningún evento.
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";

/** ADR 0024, punto 2: lista cerrada. Otro módulo que use los avisos suma acá los suyos. */
export type TipoDeAviso = "resto-de-exportacion-sin-borrar" | "carpeta-de-exportacion-ilegible";

/** ADR 0024, punto 6: por qué una persona cierra el de una máquina dada de baja. La base tiene la misma lista. */
export const MOTIVOS_DE_CIERRE_A_MANO = ["carpeta-borrada-a-mano", "volumen-destruido"] as const;
export type MotivoDeCierreAMano = (typeof MOTIVOS_DE_CIERRE_A_MANO)[number];

/** Cómo se resolvió: el problema ya no está, o el motivo de quien lo cerró a mano. */
export type Resolucion = "ya-no-esta" | MotivoDeCierreAMano;

/** ADR 0024, punto 4: el resuelto se sigue viendo 30 días. */
export const DIAS_QUE_SE_VE_UN_RESUELTO = 30;

/** Quién figura en la auditoría cuando el aviso lo abre o lo cierra el sistema. */
export const ACTOR_DEL_SISTEMA = "sistema:operacion";

/** Qué identifica un problema: otro disco, otra ruta u otro tipo son otro problema. */
export type ProblemaDeOperacion = {
  tipo: TipoDeAviso;
  /**
   * Id propio y estable del disco, de 8 a 64 letras, dígitos y guiones. No es el nombre de la máquina: dos pueden tener
   * el mismo por error, y una daría por resuelto lo que sigue en el disco de la otra (ADR 0024, enmienda 2).
   */
  disco: string;
  ruta: string;
};

export type AvisoADejar = ProblemaDeOperacion & {
  /** El nombre que da el despliegue, para que una persona la encuentre. No identifica el problema. */
  maquina: string;
  /** El código del sistema (`EACCES`). Nunca el mensaje del error: si no parece un código, queda `SIN_CODIGO`. */
  codigo: string;
  ahora: Date;
};

export type AvisoDeOperacion = Omit<AvisoADejar, "ahora"> & {
  id: string;
  desde: Date;
  ultimaRevision: Date;
  resueltoEn: Date | null;
  resolucion: Resolucion | null;
  cerradoPor: string | null;
};

/** Lo que se audita, con la forma de la entrada de `auditar` de `@crm/auditoria`. */
export type RegistroDeAviso = {
  actor: string;
  accion: "abrir" | "resolver" | "cerrar-a-mano";
  /** `operacion.aviso/<id>`. */
  recurso: string;
  despues: { tipo: string; resolucion?: Resolucion };
};
export type AuditarAviso<E> = (trx: Transaction<E>, registro: RegistroDeAviso) => Promise<unknown>;

const RE_CODIGO = /^[A-Z0-9][A-Z0-9_]{1,39}$/;
const recursoDe = (id: string) => `operacion.aviso/${id}`;

/**
 * Deja un aviso. Si ese problema ya tiene uno abierto, solo actualiza su última revisión, sin auditar: así una vuelta que
 * se repite, o un proceso que reinicia, no crea otro ni toma la cabeza de la cadena (ADR 0024, punto 3).
 */
export function dejarAviso<E>(
  db: Kysely<E>,
  { tipo, disco, maquina, ruta, codigo, ahora }: AvisoADejar,
  auditar: AuditarAviso<E>,
): Promise<{ id: string; nuevo: boolean }> {
  return enTransaccion(db, async (trx) => {
    const propio = nuevoId("avi");
    const { rows } = await sql<{ id: string }>`
      insert into operacion.avisos as a (id, tipo, disco, maquina, ruta, codigo, desde, ultima_revision)
      values (${propio}, ${tipo}, ${disco}, ${maquina}, ${ruta}, ${RE_CODIGO.test(codigo) ? codigo : "SIN_CODIGO"},
              ${ahora}, ${ahora})
      on conflict (tipo, disco, ruta) where resuelto_en is null
      do update set ultima_revision = greatest(a.ultima_revision, excluded.ultima_revision)
      returning id`.execute(trx);
    const id = rows[0]?.id ?? propio;
    const nuevo = id === propio;
    if (nuevo) {
      await auditar(trx, { actor: ACTOR_DEL_SISTEMA, accion: "abrir", recurso: recursoDe(id), despues: { tipo } });
    }
    return { id, nuevo };
  });
}

/**
 * Da por resuelto el aviso abierto de un problema de ese disco; `false` si no había. Quien llama comprobó recién que el
 * problema ya no está, y solo puede decirlo si pudo leer la carpeta que lo contiene (ADR 0024, punto 4).
 */
export function darPorResuelto<E>(
  db: Kysely<E>,
  { tipo, disco, ruta, ahora }: ProblemaDeOperacion & { ahora: Date },
  auditar: AuditarAviso<E>,
): Promise<boolean> {
  return enTransaccion(db, async (trx) => {
    const resolucion: Resolucion = "ya-no-esta";
    const { rows } = await sql<{ id: string }>`
      update operacion.avisos set resuelto_en = greatest(${ahora}, desde), resolucion = ${resolucion}
       where tipo = ${tipo} and disco = ${disco} and ruta = ${ruta} and resuelto_en is null
      returning id`.execute(trx);
    const [cerrado] = rows;
    if (!cerrado) return false;
    await auditar(trx, {
      actor: ACTOR_DEL_SISTEMA,
      accion: "resolver",
      recurso: recursoDe(cerrado.id),
      despues: { tipo, resolucion },
    });
    return true;
  });
}

/** Los problemas abiertos de un disco: con qué comparar lo que hay en él, también después de reiniciar. */
export async function abiertosDelDisco<E>(
  db: Kysely<E>,
  { disco }: { disco: string },
): Promise<{ tipo: TipoDeAviso; ruta: string }[]> {
  const { rows } = await sql<{ tipo: TipoDeAviso; ruta: string }>`
    select tipo, ruta from operacion.avisos where disco = ${disco} and resuelto_en is null
     order by desde, id`.execute(db);
  return rows;
}

const esMotivo = (motivo: string): motivo is MotivoDeCierreAMano =>
  (MOTIVOS_DE_CIERRE_A_MANO as readonly string[]).includes(motivo);

/**
 * Una persona cierra el aviso de una máquina dada de baja, que nadie vuelve a mirar, con un motivo de la lista (ADR 0024,
 * punto 6). Quién puede hacerlo lo controla la ruta. Rechaza un motivo de afuera (422), un aviso que no existe (404) y uno
 * ya resuelto (409), que no cambia. Si el problema seguía y ese worker vuelve a verlo, abre otro.
 */
export function cerrarAvisoAMano<E>(
  db: Kysely<E>,
  { id, motivo, actor, ahora }: { id: string; motivo: string; actor: string; ahora: Date },
  auditar: AuditarAviso<E>,
): Promise<void> {
  return enTransaccion(db, async (trx) => {
    if (!esMotivo(motivo)) {
      const mensaje = `Elegí uno de la lista: ${MOTIVOS_DE_CIERRE_A_MANO.join(", ")}`;
      throw new ErrorDeDominio({
        codigo: "motivo-invalido",
        titulo: "El motivo no está en la lista",
        detalle: mensaje,
        errores: [{ campo: "motivo", mensaje }],
      });
    }
    // La condición va en el `update`: de dos que cierran a la vez, la segunda espera y no encuentra nada abierto.
    const { rows } = await sql<{ tipo: string }>`
      update operacion.avisos
         set resuelto_en = greatest(${ahora}, desde), resolucion = ${motivo}, cerrado_por = ${actor}
       where id = ${id} and resuelto_en is null
      returning tipo`.execute(trx);
    const [cerrado] = rows;
    if (!cerrado) {
      const existe = await sql`select 1 from operacion.avisos where id = ${id}`.execute(trx);
      throw existe.rows.length > 0 ? conflicto("El aviso ya está resuelto") : noEncontrado("Aviso", id);
    }
    await auditar(trx, {
      actor,
      accion: "cerrar-a-mano",
      recurso: recursoDe(id),
      despues: { tipo: cerrado.tipo, resolucion: motivo },
    });
  });
}

/**
 * Los abiertos, del más viejo al más nuevo, y después los resueltos en los últimos 30 días, del último al primero. Lleva la
 * máquina y la ruta: solo para el rol `administracion`, y la consulta la audita la ruta (ADR 0024, puntos 7 y 8).
 */
export async function listarAvisos<E>(db: Kysely<E>, { ahora }: { ahora: Date }): Promise<AvisoDeOperacion[]> {
  const { rows } = await sql<AvisoDeOperacion>`
    select id, tipo, disco, maquina, ruta, codigo, desde, ultima_revision as "ultimaRevision",
           resuelto_en as "resueltoEn", resolucion, cerrado_por as "cerradoPor"
      from operacion.avisos
     where resuelto_en is null
        or resuelto_en >= ${ahora}::timestamptz - make_interval(days => ${DIAS_QUE_SE_VE_UN_RESUELTO})
     order by resuelto_en desc nulls first, desde, id`.execute(db);
  return rows;
}
