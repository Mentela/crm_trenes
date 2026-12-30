// Autoridad vial de cada paso a nivel y señales P.1 y P.3 colocadas por el concesionario (REQ-RED-015).
//
// Técnico 27.10.3 y 27.10.4 (Dto. 747/1988): el ferrocarril coloca las señales P.1 y P.3 y puede reclamar el pago a
// cada autoridad vial; 27.10.5–6: el cierre de un paso se coordina con la autoridad vial local. La autoridad vial se
// versiona con el patrón de vigencia (REQ-RED-033): una ruta puede pasar de la provincia al municipio. Las colocaciones
// son hechos con fecha y constancia y solo se agregan. Toda escritura audita y publica su evento en la misma
// transacción.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type Conexion,
  type DatosAutoridadVialDePasoAsignada,
  type DatosSenalDePasoColocada,
  EVENTOS_DE_RED_FERROVIARIA,
  type PasoANivelConAutoridadVial,
  type ReclamoPorAutoridadVial,
  type SenalColocada,
  type VersionDeAutoridadVial,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type AutoridadVial,
  agruparPorAutoridadVial,
  type NivelDeAutoridadVial,
  type SenalDelPaso,
  validarAutoridadVial,
  validarColocacionDeSenal,
} from "../dominio/autoridadVial.ts";
import { seSuperponen } from "../dominio/datosDePaso.ts";
import { pasoANivelInvalido } from "../dominio/pasosANivel.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import {
  cambioDeFila,
  idDePaso,
  pasoParaCambiar,
  rechazarSiNoEsPosterior,
  recursoDePaso,
  resumir,
} from "./condicionLegal.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { datosDelPasoEnElTiempo, pasosANivelALaFecha } from "./pasosANivel.ts";
import { fechaInvalida } from "./puntos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type FilaDeAutoridad = {
  paso_a_nivel_id: string;
  version_id: string;
  nivel: NivelDeAutoridadVial;
  nombre: string;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  acto: string | null;
  acto_fecha: string | null;
  fundamento: string | null;
  autor: string;
  retroactivo: boolean;
};

const COLUMNAS_DE_AUTORIDAD = sql`
  v.paso_a_nivel_id::text as paso_a_nivel_id, v.id::text as version_id, v.nivel, v.nombre,
  v.vigente_desde::text as vigente_desde, v.vigente_hasta::text as vigente_hasta,
  c.vigente_desde::text as cambio_vigente_desde, c.acto, c.acto_fecha::text as acto_fecha, c.fundamento, c.autor,
  c.retroactivo`;

const aAutoridad = (f: FilaDeAutoridad): VersionDeAutoridadVial => ({
  versionId: f.version_id,
  nivel: f.nivel,
  nombre: f.nombre,
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
  cambio: cambioDeFila(f),
});

/** La historia de la autoridad vial de un PaN, de la primera versión a la última (vacía si no existe). */
export async function versionesDeAutoridadVial(
  conexion: Conexion,
  consulta: { pasoANivelId: string },
): Promise<VersionDeAutoridadVial[]> {
  const pasoANivelId = idDePaso(consulta);
  const { rows } = await sql<FilaDeAutoridad>`
    select ${COLUMNAS_DE_AUTORIDAD}
      from red_ferroviaria.autoridades_viales_de_pasos v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
     where v.paso_a_nivel_id = ${pasoANivelId}::bigint
       and ${noDadoDeBaja("paso-a-nivel", sql`v.paso_a_nivel_id`)}
     order by v.vigente_desde, v.id`.execute(conexion);
  return rows.map(aAutoridad);
}

async function autoridadesALaFecha(
  conexion: Conexion,
  ids: readonly string[],
  fecha: FechaCivil,
): Promise<Map<string, VersionDeAutoridadVial>> {
  if (ids.length === 0) return new Map();
  const { rows } = await sql<FilaDeAutoridad>`
    select ${COLUMNAS_DE_AUTORIDAD}
      from red_ferroviaria.autoridades_viales_de_pasos v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
     where v.paso_a_nivel_id = any(${ids}::bigint[])
       and daterange(v.vigente_desde, v.vigente_hasta) @> ${fecha}::date`.execute(conexion);
  return new Map(rows.map((f) => [f.paso_a_nivel_id, aAutoridad(f)]));
}

/**
 * Asigna la autoridad vial (nacional, provincial o municipal, con su nombre) de un PaN vehicular desde `vigenteDesde`
 * (o la fecha del acto), con el patrón de vigencia (REQ-RED-015 y REQ-RED-033). Rechaza un PaN que no existe (404), una
 * autoridad inválida o un PaN peatonal (`paso-a-nivel-invalido`, 422: la autoridad vial es de los pasos vehiculares) y
 * un cambio sin acto ni fundamento, que no cambia nada, que rige desde el inicio de la vigente o antes o de un PaN dado
 * de baja (`cambio-invalido`, 422).
 */
export async function asignarAutoridadVialDePaso<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { pasoANivelId: string; nivel: NivelDeAutoridadVial; nombre: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<VersionDeAutoridadVial> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = idDePaso(entrada);
  const autoridad = validarAutoridadVial(entrada);
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
    // Técnico 27.10.4: la autoridad vial es la de la calzada; un paso peatonal no la tiene. Un tipo «sin dato» se
    // acepta: relevar la autoridad no espera a relevar el tipo. El tipo se puede corregir con fecha (T1-419): no puede
    // ser peatonal ningún día desde que rige la autoridad.
    const { tipo } = await datosDelPasoEnElTiempo(trx, pasoANivelId);
    const desdeLaAsignacion = { vigenteDesde: cambio.vigenteDesde, vigenteHasta: null };
    if (tipo.some((t) => t.valor === "peatonal" && seSuperponen(t, desdeLaAsignacion))) {
      throw pasoANivelInvalido([
        { campo: "pasoANivelId", mensaje: `El paso a nivel ${pasoANivelId} es peatonal: no tiene autoridad vial` },
      ]);
    }
    const vigente = (await versionesDeAutoridadVial(trx, { pasoANivelId })).find((v) => v.vigenteHasta === null);
    rechazarSiNoEsPosterior(cambio, vigente);
    if (vigente && vigente.nivel === autoridad.nivel && vigente.nombre === autoridad.nombre) {
      throw cambioInvalido([{ campo: "nivel", mensaje: "El cambio no cambia nada de la autoridad vial vigente" }]);
    }
    const cambioId = await insertarCambio(trx, recursoDePaso(pasoANivelId), "autoridad-vial", cambio);
    if (vigente) {
      await sql`
        update red_ferroviaria.autoridades_viales_de_pasos set vigente_hasta = ${cambio.vigenteDesde}::date
         where id = ${vigente.versionId}::bigint`.execute(trx);
    }
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.autoridades_viales_de_pasos (paso_a_nivel_id, nivel, nombre, cambio_id, vigente_desde)
      values (${pasoANivelId}::bigint, ${autoridad.nivel}, ${autoridad.nombre}, ${cambioId}::bigint,
              ${cambio.vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    const nueva: VersionDeAutoridadVial = {
      ...autoridad,
      versionId: (rows[0] as { id: string }).id,
      vigenteDesde: cambio.vigenteDesde,
      vigenteHasta: null,
      cambio,
    };
    const anterior = vigente ? { ...vigente, vigenteHasta: cambio.vigenteDesde } : null;
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "asignar-autoridad-vial-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      antes: anterior,
      despues: nueva,
    });
    const datos: DatosAutoridadVialDePasoAsignada = {
      pasoANivelId,
      linea: paso.linea,
      ramal: paso.ramal,
      anterior,
      nueva,
    };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.autoridadVialDePasoAsignada, datos });
    return nueva;
  });
}

type FilaDeSenal = {
  id: string;
  paso_a_nivel_id: string;
  senal: SenalDelPaso;
  fecha: string;
  constancia: string;
  actor: string;
};

const aSenal = (f: FilaDeSenal): SenalColocada => ({
  colocacionId: f.id,
  pasoANivelId: f.paso_a_nivel_id,
  senal: f.senal,
  fecha: f.fecha,
  constancia: f.constancia,
  autor: f.actor,
});

/**
 * Registra que el concesionario colocó la señal P.1 o P.3 en un PaN, con la fecha y la constancia (REQ-RED-015; técnico
 * 27.10.4: base del reclamo de pago a la autoridad vial). La presencia de la señal en los atributos del PaN se versiona
 * aparte, con `cambiarAtributosDePasoANivel`. Rechaza un PaN que no existe (404), una colocación inválida o futura
 * (`paso-a-nivel-invalido`, 422), la misma señal ya registrada ese día y una colocación de un PaN dado de baja con fecha
 * de la baja o posterior (`cambio-invalido`, 422).
 */
export async function registrarSenalColocada<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: { pasoANivelId: string; senal: SenalDelPaso; fecha: FechaCivil; constancia: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<SenalColocada> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = idDePaso(entrada);
  const colocacion = validarColocacionDeSenal(entrada, hoy);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: false });
    if (paso.vigenteHasta !== null && colocacion.fecha >= paso.vigenteHasta) {
      throw cambioInvalido([
        { campo: "fecha", mensaje: `El paso a nivel ${pasoANivelId} tiene su baja desde ${paso.vigenteHasta}` },
      ]);
    }
    const { rows } = await sql<FilaDeSenal>`
      insert into red_ferroviaria.senales_colocadas_en_pasos (paso_a_nivel_id, senal, fecha, constancia, actor)
      values (${pasoANivelId}::bigint, ${colocacion.senal}, ${colocacion.fecha}::date, ${colocacion.constancia},
              ${contexto.actor})
      on conflict on constraint senales_colocadas_en_pasos_unica do nothing
      returning id::text as id, paso_a_nivel_id::text as paso_a_nivel_id, senal, fecha::text as fecha, constancia,
                actor`.execute(trx);
    const fila = rows[0];
    if (!fila) {
      throw cambioInvalido([
        { campo: "fecha", mensaje: `La señal ${colocacion.senal} ya está registrada el ${colocacion.fecha}` },
      ]);
    }
    const registrada = aSenal(fila);
    await auditarSinTextos(trx, {
      de: "senalColocada",
      linea: paso.linea,
      actor: contexto.actor,
      accion: "registrar-senal-colocada-en-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      despues: registrada,
    });
    // Ley 25.326: la constancia queda en el módulo; el evento lleva el id de la colocación (anexo IV 5.3.3).
    const { constancia: _constancia, ...sinConstancia } = registrada;
    const datos: DatosSenalDePasoColocada = { ...sinConstancia, linea: paso.linea, ramal: paso.ramal };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.senalDePasoColocada, datos });
    return registrada;
  });
}

/**
 * Los PaN vehiculares que rigen en `fecha` (de una línea o toda la red) con su autoridad vial de ese día o «sin dato»
 * (REQ-RED-015), por línea, ramal y km. Un PaN de tipo «sin dato» también sale (puede ser vehicular, y así queda a la
 * vista para relevarlo); uno peatonal, no. Rechaza una fecha inválida (`ubicacion-invalida`, 400).
 */
export async function autoridadesVialesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<PasoANivelConAutoridadVial[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const pasos = (await pasosANivelALaFecha(conexion, { fecha: consulta.fecha, linea: consulta.linea })).filter(
    (p) => p.tipo !== "peatonal",
  );
  const autoridades = await autoridadesALaFecha(
    conexion,
    pasos.map((p) => p.pasoANivelId),
    consulta.fecha,
  );
  return pasos.map((p) => ({
    ...resumir(p),
    autoridadVial: autoridades.get(p.pasoANivelId) ?? { sinDato: true, texto: "" },
  }));
}

/**
 * El listado por autoridad vial (REQ-RED-015; técnico 27.10.4, base del reclamo de pago): para cada autoridad vial de
 * `fecha` (y al final la «sin dato»), sus PaN no peatonales que rigen ese día con las señales P.1 y P.3 que colocó el
 * concesionario hasta ese día y la fecha de cada colocación. Un PaN sin colocaciones no se reclama y no sale. Con
 * `nivel` o `nombre`, solo esa autoridad. Rechaza una fecha inválida (`ubicacion-invalida`, 400).
 */
export async function reclamoPorAutoridadVial(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; nivel?: NivelDeAutoridadVial; nombre?: string },
): Promise<ReclamoPorAutoridadVial[]> {
  const pasos = await autoridadesVialesALaFecha(conexion, consulta);
  const ids = pasos.map((p) => p.pasoANivelId);
  const senales =
    ids.length === 0
      ? []
      : (
          await sql<FilaDeSenal>`
            select id::text as id, paso_a_nivel_id::text as paso_a_nivel_id, senal, fecha::text as fecha, constancia,
                   actor
              from red_ferroviaria.senales_colocadas_en_pasos
             where paso_a_nivel_id = any(${ids}::bigint[]) and fecha <= ${consulta.fecha}::date
             order by fecha, senal, id`.execute(conexion)
        ).rows.map(aSenal);
  const senalesDe = new Map<string, SenalColocada[]>();
  for (const s of senales) senalesDe.set(s.pasoANivelId, [...(senalesDe.get(s.pasoANivelId) ?? []), s]);
  const nombre = consulta.nombre?.trim().toLowerCase();
  const conSenales = pasos.flatMap((p) => {
    const delPaso = senalesDe.get(p.pasoANivelId);
    if (delPaso === undefined) return [];
    const autoridadVial: AutoridadVial | null =
      "nivel" in p.autoridadVial ? { nivel: p.autoridadVial.nivel, nombre: p.autoridadVial.nombre } : null;
    if (consulta.nivel !== undefined && autoridadVial?.nivel !== consulta.nivel) return [];
    if (nombre !== undefined && autoridadVial?.nombre.toLowerCase() !== nombre) return [];
    const { autoridadVial: _version, ...resumen } = p;
    return [{ ...resumen, autoridadVial, senales: delPaso }];
  });
  return agruparPorAutoridadVial(conSenales).map((g) => ({
    autoridadVial: g.autoridadVial ?? { sinDato: true, texto: "" },
    pasos: g.pasos.map(({ autoridadVial: _autoridad, ...paso }) => paso),
  }));
}
