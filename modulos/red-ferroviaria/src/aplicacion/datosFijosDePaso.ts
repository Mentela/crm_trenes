// Completar los campos fijos de un paso a nivel que quedaron «sin dato» (REQ-RED-013, T1-100).
//
// El anexo 1 de cada línea no imprime todo lo que el requisito pide (Urquiza no dice si el paso es vehicular o peatonal
// ni su carácter; San Martín no trae la provincia): esos campos quedan «sin dato» y salen en el listado para relevar.
// Lo relevado se completa **una sola vez**, con el fundamento que lo respalda; un valor ya cargado no se pisa (contrato
// 24.3.3). Cada campo completado queda en `datos_fijos_completados_de_pasos` con el texto que imprimió el anexo, y la
// base solo deja pasar la columna de `null` a ese valor (0014-datos-fijos-completados-de-pasos.sql). En la misma
// transacción, con el candado del PaN, audita y publica `red-ferroviaria.datos-fijos-de-paso-a-nivel-completados`.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import {
  type Conexion,
  type DatoFijoCompletado,
  type DatosFijosDePasoANivelCompletados,
  EVENTOS_DE_RED_FERROVIARIA,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import type { CampoSinDato } from "../dominio/capas.ts";
import {
  CAMPOS_FIJOS_DE_PASO,
  type CampoFijoDePaso,
  type DatosFijosDelPaso,
  type EntradaDeDatosFijos,
  pasoANivelInvalido,
  rechazarSiYaTieneValor,
  validarCompletadoDeDatosFijos,
} from "../dominio/pasosANivel.ts";
import { idDePaso, pasoParaCambiar, recursoDePaso } from "./condicionLegal.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { inicioDelPaso, pasosConSusDatos, SIN_FECHA } from "./pasosANivel.ts";
import { rechazarPasoRepetido } from "./repetidos.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type FilaDeFijos = {
  denominacion: string | null;
  provincia: string | null;
  tipo: string | null;
  caracter: string | null;
  sin_dato: Record<string, string>;
};

/** Los campos fijos del PaN, con sus correcciones: el valor o «sin dato» con el texto del anexo. */
async function datosFijos(trx: Conexion, pasoANivelId: string): Promise<DatosFijosDelPaso> {
  const fila = (
    await sql<FilaDeFijos>`
      select denominacion, provincia, tipo, caracter, sin_dato
        from ${pasosConSusDatos(SIN_FECHA, sql<boolean>`b.id = ${pasoANivelId}::bigint`)} p`.execute(trx)
  ).rows[0] as FilaDeFijos;
  const campo = (nombre: CampoFijoDePaso): string | CampoSinDato =>
    fila[nombre] ?? { sinDato: true, texto: fila.sin_dato[nombre] ?? "" };
  return {
    denominacion: campo("denominacion"),
    provincia: campo("provincia"),
    tipo: campo("tipo"),
    caracter: campo("caracter"),
  } as DatosFijosDelPaso;
}

/**
 * Técnico 27.10.4: la autoridad vial es la de la calzada; un paso peatonal no la tiene. Es la misma regla que aplica
 * `asignarAutoridadVialDePaso` en el otro sentido: con el candado del PaN tomado, una asignación y un completado
 * concurrentes se ordenan y el segundo ve lo que dejó el primero (T1-162).
 */
async function rechazarSiTieneAutoridadVialVigente(trx: Conexion, pasoANivelId: string): Promise<void> {
  const { rows } = await sql<{ nombre: string }>`
    select nombre from red_ferroviaria.autoridades_viales_de_pasos
     where paso_a_nivel_id = ${pasoANivelId}::bigint and vigente_hasta is null`.execute(trx);
  const vigente = rows[0];
  if (vigente) {
    throw pasoANivelInvalido([
      {
        campo: "tipo",
        mensaje: `El paso a nivel ${pasoANivelId} tiene autoridad vial vigente (${vigente.nombre}): no puede ser peatonal`,
      },
    ]);
  }
}

/**
 * Completa la denominación, la provincia, el tipo o el carácter de un PaN que quedaron «sin dato» (REQ-RED-013), con
 * el fundamento del relevamiento. Cada campo se completa una sola vez: un valor ya cargado no se pisa
 * (`paso-a-nivel-invalido`, 422). Rechaza un PaN que no existe (404), uno dado de baja (`cambio-invalido`, 422) y un
 * completado sin campos, sin fundamento o con valores que no son del pliego (`paso-a-nivel-invalido`, 422), y el tipo
 * «peatonal» de un PaN con autoridad vial vigente (`paso-a-nivel-invalido`, 422; técnico 27.10.4). La denominación que
 * lo deja igual a otro algún día, 409 (REQ-RED-004): para que dos completados a la vez se vean, quien llama toma antes el
 * candado de importación de la línea (`completarDatosDePaso`). Después, el campo deja de salir en el listado para relevar.
 */
export async function completarDatosFijosDePasoANivel<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: EntradaDeDatosFijos & { pasoANivelId: string },
  contexto: ContextoDeEscritura,
): Promise<DatosFijosDePasoANivelCompletados> {
  const pasoANivelId = idDePaso(entrada);
  const { campos, fundamento } = validarCompletadoDeDatosFijos(entrada);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    // Toma el candado del PaN: dos completados del mismo PaN se ordenan y el segundo ve lo que dejó el primero.
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
    const antes = await datosFijos(trx, pasoANivelId);
    rechazarSiYaTieneValor(antes, campos);
    if (campos.tipo === "peatonal") await rechazarSiTieneAutoridadVialVigente(trx, pasoANivelId);

    const completados: DatoFijoCompletado[] = [];
    for (const campo of CAMPOS_FIJOS_DE_PASO) {
      const valor = campos[campo];
      if (valor === undefined) continue;
      const textoDelAnexo = (antes[campo] as CampoSinDato).texto;
      await sql`
        insert into red_ferroviaria.datos_fijos_completados_de_pasos (paso_a_nivel_id, campo, valor, texto_del_anexo,
               fundamento, actor)
        values (${pasoANivelId}::bigint, ${campo}, ${valor}, ${textoDelAnexo}, ${fundamento}, ${contexto.actor})`.execute(
        trx,
      );
      completados.push({ campo, valor, textoDelAnexo });
    }
    const nombres = completados.map((c) => c.campo);
    const valor = (campo: CampoFijoDePaso) => campos[campo] ?? null;
    // Solo pasa de «sin dato» a un valor: `coalesce` deja como está lo que no se completa.
    await sql`
      update red_ferroviaria.pasos_a_nivel
         set denominacion = coalesce(${valor("denominacion")}, denominacion),
             provincia = coalesce(${valor("provincia")}, provincia),
             tipo = coalesce(${valor("tipo")}, tipo),
             caracter = coalesce(${valor("caracter")}, caracter),
             sin_dato = sin_dato - ${nombres}::text[]
       where id = ${pasoANivelId}::bigint`.execute(trx);
    if (campos.denominacion !== undefined) {
      // Lo completado vale desde que el paso rige.
      const vigencia = { vigenteDesde: await inicioDelPaso(trx, pasoANivelId), vigenteHasta: null };
      await rechazarPasoRepetido(trx, paso, [vigencia]);
    }

    const datos: DatosFijosDePasoANivelCompletados = {
      pasoANivelId,
      linea: paso.linea,
      ramal: paso.ramal,
      km: paso.km,
      completados,
      fundamento,
    };
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "completar-datos-fijos-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      antes,
      despues: { ...antes, ...campos, fundamento },
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.datosFijosDePasoANivelCompletados, datos });
    return datos;
  });
}

/** Los campos fijos completados de un PaN, en el orden en que se completaron (vacío si no hay o no existe). */
export async function datosFijosCompletadosDelPasoANivel(
  conexion: Conexion,
  consulta: { pasoANivelId: string },
): Promise<(DatoFijoCompletado & { fundamento: string; autor: string })[]> {
  if (typeof consulta?.pasoANivelId !== "string" || !/^\d{1,18}$/.test(consulta.pasoANivelId)) return [];
  const { rows } = await sql<{
    campo: CampoFijoDePaso;
    valor: string;
    texto_del_anexo: string;
    fundamento: string;
    actor: string;
  }>`
    select campo, valor, texto_del_anexo, fundamento, actor
      from red_ferroviaria.datos_fijos_completados_de_pasos
     where paso_a_nivel_id = ${consulta.pasoANivelId}::bigint
       and ${noDadoDeBaja("paso-a-nivel", sql`paso_a_nivel_id`)}
     order by id`.execute(conexion);
  return rows.map((f) => ({
    campo: f.campo,
    valor: f.valor,
    textoDelAnexo: f.texto_del_anexo,
    fundamento: f.fundamento,
    autor: f.actor,
  }));
}
