// Casos de uso del sistema conectado de cada línea (REQ-STC-002; contrato 5.2.1 inc. 7 y 7.7.2). Toda escritura va en
// una transacción que también audita y publica el evento (outbox): cada cambio de configuración queda auditado.
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario autenticado y exige su alcance
// sobre la línea; la lectura y la edición cargan el sistema conectado y llaman `exigir` antes de tocarlo; los listados
// filtran el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosSistemaConectado, EVENTOS_DE_STC } from "../contratos.ts";
import type { TablasDeStc } from "../db/esquema.ts";
import type { TipoDeInstrumento, TipoDeSistema } from "../dominio/catalogos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { type DatosDeSistema, erroresDeSistema, exigirSinErrores } from "../dominio/sistemaConectado.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeAlcance,
  conflictoSiDuplicado,
  type Db,
  type DependenciasDeStc,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";

export type NuevoSistema = DatosDeSistema;

/** Lo que se puede cambiar, con la versión que se editó. */
export type CambiosDeSistema = Partial<DatosDeSistema> & { version: number };

export type SistemaConectado = DatosDeSistema & {
  id: string;
  empresaId: string;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

export const TIPO = "Sistema conectado";
const recurso = (id: string) => `stc.sistema-conectado/${id}`;
const YA_HAY_UNO = "La línea ya tiene un sistema conectado: cambialo con una edición";

const comoTexto = (columna: "instrumento_vigente_desde" | "instrumento_vence_el" | "rige_desde" | "conservar_hasta") =>
  sql<string | null>`${sql.ref(`s.${columna}`)}::text`.as(columna);

export function consultaDeSistemas(db: Db | Trx) {
  return db
    .selectFrom("stc.sistemas_conectados as s")
    .select([
      "s.id",
      "s.empresa_id",
      "s.linea",
      "s.tipo",
      "s.nombre",
      "s.instrumento_tipo",
      "s.instrumento_referencia",
      comoTexto("instrumento_vigente_desde"),
      comoTexto("instrumento_vence_el"),
      comoTexto("rige_desde"),
      comoTexto("conservar_hasta"),
      "s.version",
      "s.registrado_por",
      "s.registrado_en",
      "s.actualizado_en",
    ]);
}

export type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeSistemas>["executeTakeFirstOrThrow"]>>;

export const datosDe = (fila: Fila): DatosDeSistema => ({
  linea: fila.linea,
  tipo: fila.tipo as TipoDeSistema,
  nombre: fila.nombre,
  instrumento:
    fila.instrumento_tipo === null
      ? null
      : {
          tipo: fila.instrumento_tipo as TipoDeInstrumento,
          referencia: fila.instrumento_referencia as string,
          vigenteDesde: fila.instrumento_vigente_desde as string,
          venceEl: fila.instrumento_vence_el as string,
        },
  rigeDesde: fila.rige_desde as string,
});

const armar = (fila: Fila): SistemaConectado => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  ...datosDe(fila),
  conservarHasta: fila.conservar_hasta as string,
  version: fila.version,
  registradoPor: fila.registrado_por,
  registradoEn: new Date(fila.registrado_en).toISOString(),
  actualizadoEn: new Date(fila.actualizado_en).toISOString(),
});

/** El recurso para `exigir`: es de la línea entera, sin ramal. */
const alcanceDe = (fila: Fila) => ({ tipo: TIPO, id: fila.id, empresa: fila.empresa_id, linea: fila.linea });

export const publicado = (sistema: SistemaConectado): DatosSistemaConectado => ({
  sistemaId: sistema.id,
  empresaId: sistema.empresaId,
  linea: sistema.linea,
  tipo: sistema.tipo,
  nombre: sistema.nombre,
  instrumento: sistema.instrumento,
  rigeDesde: sistema.rigeDesde,
  conservarHasta: sistema.conservarHasta,
});

const normalizar = (datos: DatosDeSistema): DatosDeSistema => ({
  linea: datos.linea,
  tipo: datos.tipo,
  nombre: datos.nombre.trim(),
  instrumento: datos.instrumento
    ? {
        tipo: datos.instrumento.tipo,
        referencia: datos.instrumento.referencia.trim(),
        vigenteDesde: datos.instrumento.vigenteDesde,
        venceEl: datos.instrumento.venceEl,
      }
    : null,
  rigeDesde: datos.rigeDesde,
});

const columnas = (datos: DatosDeSistema) => ({
  linea: datos.linea,
  tipo: datos.tipo,
  nombre: datos.nombre,
  instrumento_tipo: datos.instrumento?.tipo ?? null,
  instrumento_referencia: datos.instrumento?.referencia ?? null,
  instrumento_vigente_desde: datos.instrumento?.vigenteDesde ?? null,
  instrumento_vence_el: datos.instrumento?.venceEl ?? null,
  rige_desde: datos.rigeDesde,
});

/** Alta del sistema conectado de una línea (REQ-STC-002). Una línea ya configurada por la empresa da 409. */
export async function registrarSistema(
  deps: DependenciasDeStc,
  usuario: Usuario,
  entrada: NuevoSistema,
): Promise<SistemaConectado> {
  const datos = normalizar(entrada);
  exigirSinErrores(erroresDeSistema(datos));
  // La empresa es la del usuario, nunca la del cuerpo; la línea tiene que estar en su alcance.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: "Línea", id: datos.linea, empresa, linea: datos.linea });
  const id = nuevoId("sco");
  const conservar = conservarHasta(deps.concesion.finDeConcesion);

  return conflictoSiDuplicado(
    enTransaccion(deps.db, async (trx) => {
      await trx
        .insertInto("stc.sistemas_conectados")
        .values({
          id,
          empresa_id: empresa,
          ...columnas(datos),
          conservar_hasta: conservar,
          registrado_por: actorDe(usuario),
        })
        .execute();
      const sistema = armar(await consultaDeSistemas(trx).where("s.id", "=", id).executeTakeFirstOrThrow());
      await auditar<TablasDeStc>(trx, {
        actor: actorDe(usuario),
        accion: "crear",
        recurso: recurso(id),
        despues: sistema,
      });
      await publicar(trx, { ...EVENTOS_DE_STC.sistemaConectadoRegistrado, datos: publicado(sistema) });
      return sistema;
    }),
    YA_HAY_UNO,
  );
}

/** Un sistema conectado por id, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerSistema(deps: DependenciasDeStc, usuario: Usuario, id: string): Promise<SistemaConectado> {
  const fila = await consultaDeSistemas(deps.db).where("s.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(fila);
}

export type FiltroDeSistemas = { linea?: string; despuesDe?: string; limite?: number };

/** Sistemas conectados que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarSistemas(
  deps: DependenciasDeStc,
  usuario: Usuario,
  filtro: FiltroDeSistemas = {},
): Promise<{ sistemas: SistemaConectado[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeSistemas(deps.db)
    .where(condicionDeAlcance(alcance, "s"))
    .orderBy("s.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("s.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    sistemas: pagina.map(armar),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Cambio del sistema conectado de una línea (otro sistema, otra licencia, otra fecha desde la que rige). La empresa no
 * cambia nunca; si cambia la línea, el usuario también tiene que poder escribir en la nueva. Con una versión vieja, 409.
 */
export async function editarSistema(
  deps: DependenciasDeStc,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeSistema,
): Promise<SistemaConectado> {
  return conflictoSiDuplicado(
    enTransaccion(deps.db, async (trx) => {
      const fila = await consultaDeSistemas(trx).where("s.id", "=", id).forUpdate().executeTakeFirst();
      if (!fila) throw noEncontrado(TIPO, id);
      exigir(usuario, "escribir", alcanceDe(fila));
      if (cambios.version !== fila.version) throw versionCambiada();

      const antes = datosDe(fila);
      const { version: _, ...pedidos } = cambios;
      const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
      const despues = normalizar({ ...antes, ...definidos });
      exigirSinErrores(erroresDeSistema(despues));
      const cambiados = camposCambiados(antes, despues);
      if (cambiados.length === 0) return armar(fila);

      if (despues.linea !== antes.linea) {
        exigir(usuario, "escribir", {
          tipo: "Línea",
          id: despues.linea,
          empresa: fila.empresa_id,
          linea: despues.linea,
        });
      }

      const anterior = armar(fila);
      await trx
        .updateTable("stc.sistemas_conectados")
        .set({ ...columnas(despues), version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
        .where("id", "=", id)
        .execute();
      const sistema = armar(await consultaDeSistemas(trx).where("s.id", "=", id).executeTakeFirstOrThrow());
      await auditar<TablasDeStc>(trx, {
        actor: actorDe(usuario),
        accion: "modificar",
        recurso: recurso(id),
        antes: anterior,
        despues: sistema,
      });
      await publicar(trx, {
        ...EVENTOS_DE_STC.sistemaConectadoActualizado,
        datos: { ...publicado(sistema), cambios: cambiados, version: sistema.version },
      });
      return sistema;
    }),
    YA_HAY_UNO,
  );
}
