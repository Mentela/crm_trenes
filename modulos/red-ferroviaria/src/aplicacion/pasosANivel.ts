// Inventario de pasos a nivel (REQ-RED-013), con el informe de carga de los listados (REQ-RED-004) y el control de la
// provincia contra la jurisdicción del km (REQ-RED-020).
//
// La importación, en una sola transacción y con el candado de importación de la línea: lee la planilla con el dominio,
// agrega los rechazos que salen de la base (ramal que no está en la red o es de otra línea, PaN ya cargado de otra
// fila, fila ya cargada con otros datos) y las observaciones (provincia del anexo distinta de la jurisdicción del km),
// guarda la importación con su informe, cada PaN con su fila de origen y la primera versión de sus atributos con un
// cambio cuyo fundamento es el listado (REQ-RED-033), audita y publica `red-ferroviaria.pasos-a-nivel-importados`.
// Idempotente: una fila del anexo es una sola por línea, página y fila; volver a importar el mismo archivo no carga nada
// y da el mismo informe.
//
// Anexo IV 5.3.3: las multas de un PaN dependen de su protección y las de barreras automáticas solo rigen en zona
// urbana; por eso la protección, la zona urbana y las señales P.1 y P.3 cambian con fecha (`cambiarAtributosDePasoANivel`)
// y cada lectura recibe la fecha explícita: devuelve la versión que regía ese día.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type TablasDeRed, ubicacionInvalida } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type Conexion,
  type ConsultaDeCercania,
  type DatosAtributosDePasoANivelCambiados,
  type DatosPasosANivelImportados,
  EVENTOS_DE_RED_FERROVIARIA,
  MAXIMO_DE_UBICACIONES_POR_CONSULTA,
  type PasoANivelCercano,
  type PasoANivelDeLaRed,
  type PasoANivelPorId,
  type PasoANivelSinDato,
  type VersionDeAtributosDePaso,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { filaDadaDeBaja } from "../dominio/bajaDeElementos.ts";
import type { CampoSinDato } from "../dominio/capas.ts";
import {
  CAMPOS_CORREGIBLES_DE_PASO,
  type CampoCorregibleDePaso,
  type CorreccionRegistrada,
  type TramoDeValor,
  valoresEnElTiempo,
} from "../dominio/datosDePaso.ts";
import { jurisdiccionEn } from "../dominio/jurisdiccion.ts";
import { normalizarKm } from "../dominio/km.ts";
import type { RechazoPosterior } from "../dominio/listadoDeRamales.ts";
import {
  type AtributosDelPaso,
  analizarPasosANivel,
  type CambioDeAtributos,
  type CampoDePaso,
  camposSinDato,
  cerrarInformeDePasosANivel,
  claveDePaso,
  type DatosFijosDelPaso,
  type FilaDePasoANivel,
  type InformeDePasosANivel,
  pasosANivelEntre,
  provinciaDistinta,
  validarCambioDeAtributos,
} from "../dominio/pasosANivel.ts";
import { puntosAMenosDe } from "../dominio/puntos.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { canonico } from "./anexoIII.ts";
import { insertarCambio } from "./capas.ts";
import { avisosDeLugaresConBajas, noDadoDeBaja } from "./dadosDeBaja.ts";
import type { FilaDelListado } from "./fueraDeTramo.ts";
import { jurisdiccionesALaFecha } from "./jurisdicciones.ts";
import { type DatosDeImportacion, validarImportacion } from "./listados.ts";
import { DISTANCIA_MAXIMA_KM, distanciaInvalida, fechaInvalida } from "./puntos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

const RE_ID = /^\d{1,18}$/;
const recurso = (pasoANivelId: string) => `paso-a-nivel/${pasoANivelId}`;

export type ResultadoDePasosANivel = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDePasosANivel;
  /** PaN cargados por esta importación (0 si el archivo ya estaba cargado). */
  pasosNuevos: number;
  /** Dónde está cada fila cargada del archivo, la haya cargado esta importación u otra anterior. */
  filasCargadas: FilaDelListado[];
};

/** Lo que identifica a una fila cargada: con esto se reconoce la misma fila en otra importación. */
const datosDeLaFila = (f: FilaDePasoANivel) => ({
  codigoDeRamal: f.codigoDeRamal,
  ramal: f.ramal,
  km: f.km,
  fijos: f.fijos,
  atributos: f.atributos,
});

const esSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" && valor !== null && (valor as CampoSinDato).sinDato === true;

/** El valor de la columna (`null` si es «sin dato») y, aparte, los textos de los campos sin dato. */
function enColumnas<C extends Record<string, unknown>>(campos: C) {
  const columnas: Record<string, unknown> = {};
  const sinDato: Record<string, string> = {};
  for (const [campo, valor] of Object.entries(campos)) {
    if (esSinDato(valor)) {
      columnas[campo] = null;
      sinDato[campo] = valor.texto;
    } else {
      columnas[campo] = valor;
    }
  }
  return { columnas: columnas as { [K in keyof C]: Exclude<C[K], CampoSinDato> | null }, sinDato };
}

/** El campo leído de la base: el valor o «sin dato» con el texto del anexo. */
const campo = <T>(valor: T | null, sinDato: Record<string, string>, nombre: string): CampoDePaso<T> =>
  valor === null ? { sinDato: true, texto: sinDato[nombre] ?? "" } : valor;

/**
 * Importa el listado de pasos a nivel del anexo 1 de una línea y devuelve el informe de la carga. Rechaza una entrada
 * inválida (`importacion-invalida`, 422), un archivo sin el encabezado (`planilla-invalida`, 422) y una línea que no
 * está en la red (404). Las filas con problemas no frenan la importación: quedan en el informe.
 */
export async function importarPasosANivel<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ResultadoDePasosANivel> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const { linea, archivo, contenido, vigenteDesde } = validarImportacion(entrada);
  const huella = createHash("sha256").update(contenido, "utf8").digest("hex");

  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos importaciones de la misma línea en paralelo se ordenan: la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.importacion/${linea}`}, 0))`.execute(
      trx,
    );
    const existe = await trx.selectFrom("red.lineas").select("codigo").where("codigo", "=", linea).executeTakeFirst();
    if (!existe) throw noEncontrado("Línea", linea);

    const analizado = analizarPasosANivel({ linea, archivo, contenido });
    const ramales = [...new Set(analizado.filas.map((f) => f.ramal))].sort();
    const lineaDeRamal = new Map<string, string>();
    if (ramales.length > 0) {
      for (const r of await trx
        .selectFrom("red.ramales")
        .select(["id", "linea"])
        .where("id", "in", ramales)
        .execute()) {
        lineaDeRamal.set(r.id, r.linea);
      }
    }
    const yaCargadas = await filasYaCargadas(trx, linea);
    const cargados = await pasosCargados(trx, ramales);
    const avisos = await avisosDeLugaresConBajas(trx, "paso-a-nivel", { linea, listado: "pasos-a-nivel" });
    // REQ-RED-020: la jurisdicción de cada km a la vigencia de la importación.
    const jurisdicciones = await jurisdiccionesALaFecha(trx, { fecha: vigenteDesde });

    const rechazos: RechazoPosterior[] = [];
    const observaciones: RechazoPosterior[] = [];
    const nuevas = new Set<number>();
    for (const f of analizado.filas) {
      const rechazar = (motivo: RechazoPosterior["motivo"], detalle: string) =>
        rechazos.push({ lineaDelArchivo: f.lineaDelArchivo, motivo, detalle });
      const lineaDelRamal = lineaDeRamal.get(f.ramal);
      if (lineaDelRamal === undefined) {
        rechazar("ramal-desconocido", `El ramal ${f.codigoDeRamal} no está en la red`);
        continue;
      }
      if (lineaDelRamal !== linea) {
        rechazar("ramal-de-otra-linea", `El ramal ${f.codigoDeRamal} es de la línea ${lineaDelRamal}, no de ${linea}`);
        continue;
      }
      const cargada = yaCargadas.get(`${f.origen.pagina}/${f.origen.fila}`);
      if (cargada?.dado_de_baja) {
        rechazar("dado-de-baja", filaDadaDeBaja("El paso a nivel", cargada.id));
        continue;
      }
      if (cargada && cargada.datos !== canonico(datosDeLaFila(f))) {
        rechazar(
          "fila-ya-cargada-con-otros-datos",
          `La fila ${f.origen.fila} de la página ${f.origen.pagina} ya está cargada (importación ` +
            `${cargada.importacion_id}) con otros datos`,
        );
        continue;
      }
      if (!cargada) {
        const otro = cargados.get(claveDePaso({ ramal: f.ramal, km: f.km, denominacion: f.fijos.denominacion }));
        if (otro) {
          rechazar(
            "duplicado",
            `El PaN ya está cargado, de la fila ${otro.fila} de la página ${otro.pagina} (importación ` +
              `${otro.importacion_id})`,
          );
          continue;
        }
        nuevas.add(f.lineaDelArchivo);
      }
      // También con la fila ya cargada: así importar dos veces da el mismo informe.
      const detalle = provinciaDistinta(
        f,
        jurisdiccionEn(jurisdicciones, { ramal: f.ramal, km: f.km, fecha: vigenteDesde }),
      );
      if (detalle !== null) {
        observaciones.push({ lineaDelArchivo: f.lineaDelArchivo, motivo: "provincia-distinta", detalle });
      }
      const aviso = cargada
        ? avisos.yaCargada({ importacionId: cargada.importacion_id, ...f.origen })
        : avisos.alCargar(f);
      if (aviso !== undefined) {
        observaciones.push({ lineaDelArchivo: f.lineaDelArchivo, motivo: "dado-de-baja", detalle: aviso });
      }
    }

    const { filas, informe } = cerrarInformeDePasosANivel(analizado, rechazos, observaciones);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'pasos-a-nivel', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    let cambioId: string | null = null;
    let pasosNuevos = 0;
    for (const f of filas) {
      if (!nuevas.has(f.lineaDelArchivo)) continue;
      // REQ-RED-033: la primera versión de los atributos se respalda en el listado (un cambio por importación).
      cambioId ??= await insertarCambio(trx, `importacion/${importacionId}`, "pasos-a-nivel", {
        vigenteDesde,
        acto: null,
        actoFecha: null,
        fundamento: `PBCP de ${linea}, anexo 1, listado de pasos a nivel (importación ${importacionId})`,
        autor: contexto.actor,
        retroactivo: vigenteDesde < hoy,
      });
      const fijos = enColumnas(f.fijos);
      const { rows } = await sql<{ id: string }>`
        insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, denominacion, provincia, tipo, caracter, sin_dato,
               archivo, pagina, fila, texto, datos, importacion_id)
        values (${linea}, ${f.ramal}, ${f.km.toFixed(3)}, ${fijos.columnas.denominacion}, ${fijos.columnas.provincia},
                ${fijos.columnas.tipo}, ${fijos.columnas.caracter}, ${JSON.stringify(fijos.sinDato)}::jsonb,
                ${f.origen.archivo}, ${f.origen.pagina}, ${f.origen.fila}, ${f.texto},
                ${JSON.stringify(datosDeLaFila(f))}::jsonb, ${importacionId}::bigint)
        returning id::text as id`.execute(trx);
      await insertarVersion(trx, (rows[0] as { id: string }).id, f.atributos, cambioId, vigenteDesde);
      pasosNuevos += 1;
    }

    const datos: DatosPasosANivelImportados = {
      importacionId,
      linea,
      archivo,
      huella,
      vigenteDesde,
      filas: informe.filas,
      pasosNuevos,
    };
    await auditarSinTextos(trx, {
      de: "importacion",
      linea,
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.importacion/${importacionId}`,
      despues: datos,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.pasosANivelImportados,
      datos: { ...datos, archivo: MARCA_DE_RESERVADO },
    });
    return { importacionId, huella, informe, pasosNuevos, filasCargadas: filas.map((f) => f.origen) };
  });
}

const pasoANivelConcurrente = (pasoANivelId: string) =>
  new ErrorDeDominio({
    codigo: "paso-a-nivel-concurrente",
    titulo: "El paso a nivel cambió al mismo tiempo",
    estado: 409,
    detalle: `Otro cambio del paso a nivel ${pasoANivelId} se registró al mismo tiempo: volvé a leerlo`,
  });

async function insertarVersion(
  trx: Conexion,
  pasoANivelId: string,
  atributos: AtributosDelPaso,
  cambioId: string,
  vigenteDesde: FechaCivil,
): Promise<string> {
  const { columnas, sinDato } = enColumnas(atributos);
  try {
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.atributos_de_pasos_a_nivel (paso_a_nivel_id, proteccion, zona_urbana, senal_p1,
             senal_p3, sin_dato, cambio_id, vigente_desde)
      values (${pasoANivelId}::bigint, ${columnas.proteccion}, ${columnas.zonaUrbana}, ${columnas.senalP1},
              ${columnas.senalP3}, ${JSON.stringify(sinDato)}::jsonb, ${cambioId}::bigint, ${vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    return (rows[0] as { id: string }).id;
  } catch (error) {
    if ((error as { code?: unknown }).code === "23P01") throw pasoANivelConcurrente(pasoANivelId);
    throw error;
  }
}

export const CAMPOS_VERSIONADOS = ["proteccion", "zonaUrbana", "senalP1", "senalP3"] as const;

/**
 * Cambia la protección, la zona urbana o la presencia de las señales P.1 y P.3 de un PaN desde `vigenteDesde` (o la
 * fecha del acto), con el patrón de vigencia (REQ-RED-033): le pone la baja a la versión vigente y crea otra, así la
 * anterior queda con su fecha. Devuelve la versión nueva. Rechaza un PaN que no existe (404), un cambio inválido
 * (`paso-a-nivel-invalido` o `cambio-invalido`, 422), uno que no cambia nada o que rige desde el inicio de la vigente
 * o antes (`cambio-invalido`, 422) y otro cambio confirmado a la vez que la base ve (`paso-a-nivel-concurrente`, 409).
 */
export async function cambiarAtributosDePasoANivel<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & CambioDeAtributos & { pasoANivelId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<VersionDeAtributosDePaso> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = String(entrada?.pasoANivelId ?? "");
  if (!RE_ID.test(pasoANivelId)) throw noEncontrado("Paso a nivel", pasoANivelId);
  const atributos = validarCambioDeAtributos(entrada);
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos cambios del mismo PaN se ordenan: el segundo lee la versión que dejó el primero, o su baja por mal cargado.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.${recurso(pasoANivelId)}`}, 0))`.execute(
      trx,
    );
    const paso = (
      await sql<{ linea: string; ramal: string }>`
        select p.linea, p.ramal from red_ferroviaria.pasos_a_nivel p
         where p.id = ${pasoANivelId}::bigint and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}`.execute(trx)
    ).rows[0];
    if (!paso) throw noEncontrado("Paso a nivel", pasoANivelId);
    const vigente = (await versionesDelPasoANivel(trx, { pasoANivelId })).find((v) => v.vigenteHasta === null);
    if (!vigente) {
      throw cambioInvalido([
        { campo: "pasoANivelId", mensaje: `El paso a nivel ${pasoANivelId} no tiene versión vigente` },
      ]);
    }
    if (cambio.vigenteDesde <= vigente.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `El cambio tiene que regir después del inicio de la versión vigente (${vigente.vigenteDesde})`,
        },
      ]);
    }
    if (CAMPOS_VERSIONADOS.every((c) => atributos[c] === undefined || atributos[c] === vigente[c])) {
      throw cambioInvalido([{ campo: "proteccion", mensaje: "El cambio no cambia nada de la versión vigente" }]);
    }
    const valores: AtributosDelPaso = {
      proteccion: atributos.proteccion ?? vigente.proteccion,
      zonaUrbana: atributos.zonaUrbana ?? vigente.zonaUrbana,
      senalP1: atributos.senalP1 ?? vigente.senalP1,
      senalP3: atributos.senalP3 ?? vigente.senalP3,
    };

    const cambioId = await insertarCambio(trx, recurso(pasoANivelId), "atributos-de-paso-a-nivel", cambio);
    const baja = await sql`
      update red_ferroviaria.atributos_de_pasos_a_nivel set vigente_hasta = ${cambio.vigenteDesde}::date
       where id = ${vigente.versionId}::bigint and vigente_hasta is null`.execute(trx);
    if (Number(baja.numAffectedRows ?? 0) !== 1) throw pasoANivelConcurrente(pasoANivelId);
    const versionId = await insertarVersion(trx, pasoANivelId, valores, cambioId, cambio.vigenteDesde);

    const anterior: VersionDeAtributosDePaso = { ...vigente, vigenteHasta: cambio.vigenteDesde };
    const nueva: VersionDeAtributosDePaso = {
      ...valores,
      versionId,
      vigenteDesde: cambio.vigenteDesde,
      vigenteHasta: null,
      cambio,
    };
    // REQ-RED-033: el cambio queda en la auditoría con la versión de antes y la de después.
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "cambiar-atributos-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recurso(pasoANivelId)}`,
      antes: anterior,
      despues: nueva,
    });
    const datos: DatosAtributosDePasoANivelCambiados = {
      pasoANivelId,
      linea: paso.linea,
      ramal: paso.ramal,
      anterior,
      nueva,
    };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.atributosDePasoANivelCambiados, datos });
    return nueva;
  });
}

type FilaDeVersion = {
  version_id: string;
  proteccion: AtributosDelPaso["proteccion"] | null;
  zona_urbana: boolean | null;
  senal_p1: boolean | null;
  senal_p3: boolean | null;
  version_sin_dato: Record<string, string>;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  acto: string | null;
  acto_fecha: string | null;
  fundamento: string | null;
  autor: string;
  retroactivo: boolean;
};

const COLUMNAS_DE_VERSION = sql`
  a.id::text as version_id, a.proteccion, a.zona_urbana, a.senal_p1, a.senal_p3, a.sin_dato as version_sin_dato,
  a.vigente_desde::text as vigente_desde, a.vigente_hasta::text as vigente_hasta,
  c.vigente_desde::text as cambio_vigente_desde, c.acto, c.acto_fecha::text as acto_fecha, c.fundamento, c.autor,
  c.retroactivo`;

const aVersion = (f: FilaDeVersion): VersionDeAtributosDePaso => ({
  versionId: f.version_id,
  proteccion: campo(
    f.proteccion as Exclude<AtributosDelPaso["proteccion"], CampoSinDato> | null,
    f.version_sin_dato,
    "proteccion",
  ),
  zonaUrbana: campo(f.zona_urbana, f.version_sin_dato, "zonaUrbana"),
  senalP1: campo(f.senal_p1, f.version_sin_dato, "senalP1"),
  senalP3: campo(f.senal_p3, f.version_sin_dato, "senalP3"),
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
  cambio: {
    vigenteDesde: f.cambio_vigente_desde,
    acto: f.acto,
    actoFecha: f.acto_fecha,
    fundamento: f.fundamento,
    autor: f.autor,
    retroactivo: f.retroactivo,
  },
});

/** La historia de los atributos de un PaN, de la primera versión a la última (vacía si no existe). */
export async function versionesDelPasoANivel(
  conexion: Conexion,
  consulta: { pasoANivelId: string },
): Promise<VersionDeAtributosDePaso[]> {
  if (typeof consulta?.pasoANivelId !== "string" || !RE_ID.test(consulta.pasoANivelId)) return [];
  const { rows } = await sql<FilaDeVersion>`
    select ${COLUMNAS_DE_VERSION}
      from red_ferroviaria.atributos_de_pasos_a_nivel a
      join red_ferroviaria.cambios c on c.id = a.cambio_id
     where a.paso_a_nivel_id = ${consulta.pasoANivelId}::bigint
       and ${noDadoDeBaja("paso-a-nivel", sql`a.paso_a_nivel_id`)}
     order by a.vigente_desde, a.id`.execute(conexion);
  return rows.map(aVersion);
}

/** Los PaN con el km corregido: buscarlos por el km cargado no alcanza. */
const CON_KM_CORREGIDO = sql`
  select paso_a_nivel_id from red_ferroviaria.correcciones_de_pasos_a_nivel where campo = 'km'`;

/** «La última registrada»: los datos que rigen después de todas las correcciones. */
export const SIN_FECHA = sql`'infinity'`;

/**
 * Los PaN que cumplen `cuales` (alias `b`, la fila como se cargó), con el km y los datos del anexo que regían en
 * `fecha` (REQ-RED-033; T1-419). Es la única forma de leerlos: la fila cargada no tiene las correcciones. Por campo vale
 * la corrección con el inicio más cercano a la fecha y, con el mismo inicio, la última registrada
 * (`0021-correcciones-de-pasos-a-nivel.sql`). El que se dio de baja por mal cargado no está, salvo que se pida (T1-514).
 */
export const pasosConSusDatos = (
  fecha: RawBuilder<unknown>,
  cuales: RawBuilder<boolean>,
  { conDadosDeBaja = false }: { conDadosDeBaja?: boolean } = {},
) => sql`(
  select b.id, b.linea, b.ramal, coalesce(d.km, b.km) as km, coalesce(d.denominacion, b.denominacion) as denominacion,
         coalesce(d.provincia, b.provincia) as provincia, coalesce(d.tipo, b.tipo) as tipo,
         coalesce(d.caracter, b.caracter) as caracter, b.sin_dato, b.archivo, b.pagina, b.fila, b.vigente_hasta
    from red_ferroviaria.pasos_a_nivel b
    cross join lateral (
      select (max(v.valor) filter (where v.campo = 'km'))::numeric(9, 3) as km,
             max(v.valor) filter (where v.campo = 'denominacion') as denominacion,
             max(v.valor) filter (where v.campo = 'provincia') as provincia,
             max(v.valor) filter (where v.campo = 'tipo') as tipo,
             max(v.valor) filter (where v.campo = 'caracter') as caracter
        from (
          select distinct on (c.campo) c.campo, c.valor
            from red_ferroviaria.correcciones_de_pasos_a_nivel c
           where c.paso_a_nivel_id = b.id and c.vigente_desde <= ${fecha}::date
           order by c.campo, c.vigente_desde desc, c.id desc
        ) v
    ) d
   where ${conDadosDeBaja ? sql`true` : noDadoDeBaja("paso-a-nivel", sql`b.id`)} and ${cuales}
)`;

/** El día desde el que rige un PaN: el de la primera versión de sus atributos. */
const INICIO_DEL_PASO = sql`
  (select min(a.vigente_desde)::text from red_ferroviaria.atributos_de_pasos_a_nivel a where a.paso_a_nivel_id = p.id)`;

export async function inicioDelPaso(conexion: Conexion, pasoANivelId: string): Promise<FechaCivil> {
  const { rows } = await sql<{ desde: FechaCivil }>`
    select ${INICIO_DEL_PASO} as desde from red_ferroviaria.pasos_a_nivel p
     where p.id = ${pasoANivelId}::bigint and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}`.execute(conexion);
  if (!rows[0]) throw noEncontrado("Paso a nivel", pasoANivelId);
  return rows[0].desde;
}

/**
 * El km y los datos del anexo de un PaN en todo el tiempo, por campo, desde que el paso rige. Quien escribe la lee con el
 * candado del PaN tomado.
 */
export async function datosDelPasoEnElTiempo(
  trx: Conexion,
  pasoANivelId: string,
): Promise<Record<CampoCorregibleDePaso, TramoDeValor[]>> {
  const { rows } = await sql<Record<CampoCorregibleDePaso, string | null> & { desde: FechaCivil }>`
    select p.km::text as km, p.denominacion, p.provincia, p.tipo, p.caracter, ${INICIO_DEL_PASO} as desde
      from red_ferroviaria.pasos_a_nivel p
     where p.id = ${pasoANivelId}::bigint and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}`.execute(trx);
  const cargado = rows[0];
  if (!cargado) throw noEncontrado("Paso a nivel", pasoANivelId);
  const { rows: registradas } = await sql<CorreccionRegistrada>`
    select campo, valor, vigente_desde::text as "vigenteDesde"
      from red_ferroviaria.correcciones_de_pasos_a_nivel
     where paso_a_nivel_id = ${pasoANivelId}::bigint
     order by id`.execute(trx);
  return Object.fromEntries(
    CAMPOS_CORREGIBLES_DE_PASO.map((c) => [
      c,
      valoresEnElTiempo(
        { valor: cargado[c], vigenteDesde: cargado.desde },
        registradas.filter((r) => r.campo === c),
      ),
    ]),
  ) as Record<CampoCorregibleDePaso, TramoDeValor[]>;
}

type FilaDePaso = FilaDeVersion & {
  id: string;
  linea: string;
  ramal: string;
  km: string;
  denominacion: string | null;
  provincia: DatosFijosDelPaso["provincia"] | null;
  tipo: DatosFijosDelPaso["tipo"] | null;
  caracter: DatosFijosDelPaso["caracter"] | null;
  sin_dato: Record<string, string>;
  archivo: string;
  pagina: number;
  fila: number;
};

const COLUMNAS_DE_PASO = sql`
  p.id::text as id, p.linea, p.ramal, p.km::text as km, p.denominacion, p.provincia, p.tipo, p.caracter, p.sin_dato,
  p.archivo, p.pagina, p.fila, ${COLUMNAS_DE_VERSION}`;

const aPaso = (f: FilaDePaso): PasoANivelDeLaRed => ({
  pasoANivelId: f.id,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  denominacion: campo(f.denominacion, f.sin_dato, "denominacion"),
  provincia: campo(
    f.provincia as Exclude<DatosFijosDelPaso["provincia"], CampoSinDato> | null,
    f.sin_dato,
    "provincia",
  ),
  tipo: campo(f.tipo as Exclude<DatosFijosDelPaso["tipo"], CampoSinDato> | null, f.sin_dato, "tipo"),
  caracter: campo(f.caracter as Exclude<DatosFijosDelPaso["caracter"], CampoSinDato> | null, f.sin_dato, "caracter"),
  origen: { linea: f.linea, archivo: f.archivo, pagina: f.pagina, fila: f.fila },
  atributos: aVersion(f),
});

/** Los PaN con la versión de sus atributos que rige en `fecha`, que cumplen `donde` (alias `p`), por ramal y km. */
async function leerPasos(
  conexion: Conexion,
  fecha: FechaCivil,
  donde: RawBuilder<boolean>,
): Promise<PasoANivelDeLaRed[]> {
  const { rows } = await sql<FilaDePaso>`
    select ${COLUMNAS_DE_PASO}
      from ${pasosConSusDatos(sql`${fecha}`, sql<boolean>`true`)} p
      join red_ferroviaria.atributos_de_pasos_a_nivel a
        on a.paso_a_nivel_id = p.id and daterange(a.vigente_desde, a.vigente_hasta) @> ${fecha}::date
      join red_ferroviaria.cambios c on c.id = a.cambio_id
     where ${donde}
     order by p.linea, p.ramal, p.km, p.id`.execute(conexion);
  return rows.map(aPaso);
}

/**
 * Los PaN que rigen en `fecha` (de una línea, un ramal o toda la red), cada uno con la versión de sus atributos de ese
 * día; con `kmDesde` y `kmHasta`, los que caen entre los dos km (REQ-RED-013: el listado de un tramo; con los extremos y
 * en cualquier orden). Rechaza una fecha inválida (`ubicacion-invalida`, 400) y un km inválido (`km-invalido`, 422).
 */
export async function pasosANivelALaFecha(
  conexion: Conexion,
  consulta: {
    fecha: FechaCivil;
    linea?: string;
    ramal?: string;
    kmDesde?: number | string;
    kmHasta?: number | string;
  },
): Promise<PasoANivelDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const condiciones: RawBuilder<boolean>[] = [sql<boolean>`true`];
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`p.linea = ${consulta.linea}`);
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`p.ramal = ${consulta.ramal}`);
  const conRango = consulta.kmDesde !== undefined || consulta.kmHasta !== undefined;
  if (!conRango) return leerPasos(conexion, consulta.fecha, sql.join(condiciones, sql` and `));
  const kmDesde = normalizarKm(consulta.kmDesde as number | string, "kmDesde");
  const kmHasta = normalizarKm(consulta.kmHasta as number | string, "kmHasta");
  condiciones.push(
    sql<boolean>`p.km between ${Math.min(kmDesde, kmHasta).toFixed(3)}::numeric and ${Math.max(kmDesde, kmHasta).toFixed(3)}::numeric`,
  );
  const pasos = await leerPasos(conexion, consulta.fecha, sql.join(condiciones, sql` and `));
  // La base filtra por el km que regía ese día; el dominio fija la regla de los extremos.
  return consulta.ramal === undefined ? pasos : pasosANivelEntre(pasos, { ramal: consulta.ramal, kmDesde, kmHasta });
}

/**
 * El listado para relevar (REQ-RED-013): los PaN que rigen en `fecha` con algún campo que el anexo no trae (o que no
 * se reconoció), con esos campos y su texto, por línea, ramal y km.
 */
export async function pasosANivelSinDato(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<PasoANivelSinDato[]> {
  const pasos = await pasosANivelALaFecha(conexion, { fecha: consulta?.fecha, linea: consulta?.linea });
  return pasos.flatMap((p) => {
    const campos = camposSinDato({ ...p, ...p.atributos });
    return campos.length === 0
      ? []
      : [
          {
            pasoANivelId: p.pasoANivelId,
            linea: p.linea,
            ramal: p.ramal,
            km: p.km,
            denominacion: p.denominacion,
            campos,
          },
        ];
  });
}

/** La ubicación con el km normalizado; rechaza una fecha, un km o una distancia inválidos. */
function validarCercania(consulta: ConsultaDeCercania): ConsultaDeCercania {
  const ramal = String(consulta?.ramal ?? "");
  const km = normalizarKm(consulta?.km);
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const distanciaKm = consulta.distanciaKm;
  if (typeof distanciaKm !== "number" || !Number.isFinite(distanciaKm) || distanciaKm < 0) throw distanciaInvalida();
  if (distanciaKm > DISTANCIA_MAXIMA_KM) throw distanciaInvalida();
  return { ramal, km, fecha: consulta.fecha, distanciaKm };
}

/** Los PaN cercanos de cada ubicación ya validada, en el mismo orden, con una sola consulta a la base para todas. */
async function leerCercanos(
  conexion: Conexion,
  ubicaciones: readonly ConsultaDeCercania[],
): Promise<PasoANivelCercano[][]> {
  // La base trae los del ramal en el rango, con su índice por ramal y km, y los de km corregido, que pueden haber
  // entrado o salido del rango; el dominio mide con el km que regía ese día, descarta los de afuera y ordena.
  const { rows } = await sql<FilaDePaso & { lugar: number }>`
    select u.lugar::int as lugar, ${COLUMNAS_DE_PASO}
      from unnest(
             ${ubicaciones.map((u) => u.ramal)}::text[],
             ${ubicaciones.map((u) => u.km - u.distanciaKm - 0.001)}::numeric[],
             ${ubicaciones.map((u) => u.km + u.distanciaKm + 0.001)}::numeric[],
             ${ubicaciones.map((u) => u.fecha)}::date[]
           ) with ordinality as u (ramal, km_desde, km_hasta, fecha, lugar)
      join lateral ${pasosConSusDatos(
        sql`u.fecha`,
        sql<boolean>`b.ramal = u.ramal and (b.km between u.km_desde and u.km_hasta or b.id in (${CON_KM_CORREGIDO}))`,
      )} p on true
      join red_ferroviaria.atributos_de_pasos_a_nivel a
        on a.paso_a_nivel_id = p.id and daterange(a.vigente_desde, a.vigente_hasta) @> u.fecha
      join red_ferroviaria.cambios c on c.id = a.cambio_id
     order by u.lugar, p.linea, p.ramal, p.km, p.id`.execute(conexion);
  const candidatos = ubicaciones.map((): PasoANivelDeLaRed[] => []);
  // `with ordinality` cuenta desde 1.
  for (const f of rows) candidatos[f.lugar - 1]?.push(aPaso(f));
  return ubicaciones.map((u, i) =>
    puntosAMenosDe(candidatos[i] ?? [], u).map((p) => ({
      pasoANivelId: p.pasoANivelId,
      linea: p.linea,
      ramal: p.ramal,
      km: p.km,
      distanciaKm: p.distanciaKm,
      denominacion: p.denominacion,
      tipo: p.tipo,
      caracter: p.caracter,
      proteccion: p.atributos.proteccion,
      zonaUrbana: p.atributos.zonaUrbana,
    })),
  );
}

/**
 * Los PaN del ramal a menos de `distanciaKm` del km en `fecha` (la distancia justa cuenta), del más cercano al más
 * lejano, con su distancia sobre las progresivas y los atributos de ese día (REQ-RED-013; la usa el puerto
 * `ConsultasDeRed` para la recurrencia de SUC). Rechaza una fecha o una distancia inválidas (`ubicacion-invalida`, 400)
 * y un km inválido (`km-invalido`, 422).
 */
export async function pasosANivelCercanos(
  conexion: Conexion,
  consulta: ConsultaDeCercania,
): Promise<PasoANivelCercano[]> {
  const [pasos] = await leerCercanos(conexion, [validarCercania(consulta)]);
  return pasos ?? [];
}

/**
 * Lo mismo que `pasosANivelCercanos` para cada ubicación, en el mismo orden y con una sola consulta a la base
 * (REQ-RED-013). Una ubicación inválida rechaza todo el pedido con su mismo código y su lugar en la lista (`campo`:
 * `ubicaciones/3/km`, desde 0); lo que no es una lista o pasa `MAXIMO_DE_UBICACIONES_POR_CONSULTA`, con
 * `ubicacion-invalida` (400).
 */
export async function pasosANivelCercanosDeVarias(
  conexion: Conexion,
  ubicaciones: readonly ConsultaDeCercania[],
): Promise<PasoANivelCercano[][]> {
  if (!Array.isArray(ubicaciones) || ubicaciones.length > MAXIMO_DE_UBICACIONES_POR_CONSULTA) {
    const mensaje = `Las ubicaciones van en una lista de hasta ${MAXIMO_DE_UBICACIONES_POR_CONSULTA}`;
    throw ubicacionInvalida(mensaje, [{ campo: "ubicaciones", mensaje }]);
  }
  const validadas = Array.from(ubicaciones, (u, i) => enSuLugar(i, () => validarCercania(u)));
  return validadas.length === 0 ? [] : leerCercanos(conexion, validadas);
}

/** Corre `validar` y, si rechaza la ubicación, dice en el error cuál de la lista es. */
function enSuLugar<T>(lugar: number, validar: () => T): T {
  try {
    return validar();
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    throw new ErrorDeDominio({
      codigo: error.codigo,
      titulo: error.titulo,
      estado: error.estado,
      detalle: `ubicaciones/${lugar}: ${error.message}`,
      errores: error.errores?.map((e) => ({ ...e, campo: `ubicaciones/${lugar}/${e.campo}` })),
    });
  }
}

/**
 * Un PaN por su id (la usa el puerto `ConsultasDeRed` para que SUC valide el cruce antes de publicar el cierre): su
 * línea, ramal y el km que regía en `fecha`, y si rige ese día, o `null` si no existe (también si el id no tiene forma de
 * id). Rige si una versión de sus atributos cubre la fecha y no tiene su baja para entonces (REQ-RED-033; contrato 24.3.3: el PaN dado
 * de baja se conserva, así que sigue existiendo con `vigente: false`); el que se dio de baja por mal cargado, ningún día
 * (T1-514). Rechaza una fecha inválida (`ubicacion-invalida`,
 * 400).
 */
export async function pasoANivelPorId(
  conexion: Conexion,
  consulta: { id: string; fecha: FechaCivil },
): Promise<PasoANivelPorId | null> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  if (typeof consulta.id !== "string" || !RE_ID.test(consulta.id)) return null;
  const { rows } = await sql<{ id: string; linea: string; ramal: string; km: string; vigente: boolean }>`
    select p.id::text as id, p.linea, p.ramal, p.km::text as km,
           (p.vigente_hasta is null or ${consulta.fecha}::date < p.vigente_hasta)
             and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)} and exists (
             select 1 from red_ferroviaria.atributos_de_pasos_a_nivel a
              where a.paso_a_nivel_id = p.id and daterange(a.vigente_desde, a.vigente_hasta) @> ${consulta.fecha}::date
           ) as vigente
      from ${pasosConSusDatos(sql`${consulta.fecha}`, sql<boolean>`b.id = ${consulta.id}::bigint`, {
        conDadosDeBaja: true,
      })} p`.execute(conexion);
  const fila = rows[0];
  if (!fila) return null;
  return { id: fila.id, linea: fila.linea, ramal: fila.ramal, km: Number(fila.km), vigente: fila.vigente };
}

type FilaCargada = { id: string; datos: string; importacion_id: string; dado_de_baja: boolean };

async function filasYaCargadas(trx: Transaction<Tablas>, linea: string): Promise<Map<string, FilaCargada>> {
  const { rows } = await sql<Omit<FilaCargada, "datos"> & { pagina: number; fila: number; datos: unknown }>`
    select p.id::text as id, p.pagina, p.fila, p.datos, p.importacion_id::text as importacion_id,
           not ${noDadoDeBaja("paso-a-nivel", sql`p.id`)} as dado_de_baja
      from red_ferroviaria.pasos_a_nivel p
     where p.linea = ${linea}`.execute(trx);
  return new Map(rows.map((f) => [`${f.pagina}/${f.fila}`, { ...f, datos: canonico(f.datos) }]));
}

/**
 * Los PaN ya cargados de esos ramales, por su clave (ramal, km y denominación), con la fila de la que salen: como los
 * imprimió el anexo y, si se completaron o corrigieron, con cada km y cada denominación que tuvieron, en todas las
 * combinaciones. Así ningún listado, con lo viejo, lo nuevo o una mezcla, carga el mismo paso dos veces: un duplicado
 * quedaría en el inventario congelado (REQ-RED-004; T1-419). El que se dio de baja por mal cargado no cuenta: otra fila puede
 * traer el correcto (T1-514).
 */
async function pasosCargados(
  trx: Transaction<Tablas>,
  ramales: readonly string[],
): Promise<Map<string, { pagina: number; fila: number; importacion_id: string }>> {
  if (ramales.length === 0) return new Map();
  // La denominación del anexo es la que imprimió, no la completada después (T1-162): así una nueva carga del mismo anexo
  // sigue reconociendo el PaN aunque se haya relevado su denominación (contrato 24.3.3).
  const { rows } = await sql<{
    ramal: string;
    km: string;
    denominacion: string;
    kms: string[];
    denominaciones: string[];
    pagina: number;
    fila: number;
    importacion_id: string;
  }>`
    select p.ramal, p.km::text as km,
           coalesce(d.texto_del_anexo, p.denominacion, p.sin_dato ->> 'denominacion', '') as denominacion,
           array(select c.valor from red_ferroviaria.correcciones_de_pasos_a_nivel c
                  where c.paso_a_nivel_id = p.id and c.campo = 'km' order by c.id) as kms,
           array_remove(p.denominacion || array(
             select c.valor from red_ferroviaria.correcciones_de_pasos_a_nivel c
              where c.paso_a_nivel_id = p.id and c.campo = 'denominacion' order by c.id), null) as denominaciones,
           p.pagina, p.fila, p.importacion_id::text as importacion_id
      from red_ferroviaria.pasos_a_nivel p
      left join red_ferroviaria.datos_fijos_completados_de_pasos d
        on d.paso_a_nivel_id = p.id and d.campo = 'denominacion'
     where p.ramal in (${sql.join(ramales)}) and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
     order by p.id`.execute(trx);
  const porClave = new Map<string, { pagina: number; fila: number; importacion_id: string }>();
  const agregar = (f: (typeof rows)[number], km: string, denominacion: string) => {
    const clave = claveDePaso({ ramal: f.ramal, km: Number(km), denominacion });
    if (!porClave.has(clave)) porClave.set(clave, f);
  };
  // Primero lo que imprimió el anexo de todos: ante dos PaN con la misma clave, manda el que la trae de origen.
  for (const f of rows) agregar(f, f.km, f.denominacion);
  for (const f of rows) {
    for (const km of [f.km, ...f.kms]) {
      for (const denominacion of [f.denominacion, ...f.denominaciones]) agregar(f, km, denominacion);
    }
  }
  return porClave;
}
