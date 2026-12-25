// Importación de los anexos 1 a 3 del PBCP de cada línea como bienes transferidos (REQ-BIE-002; PBCP art. 3.1 y
// anexos 1, 2 y 3; PBCG 3.2.2.1 inc. 1; contrato 6.1.6; circular 2, consulta 34; circular 5, consulta 111).
//
// En una sola transacción, con un candado por empresa, línea y anexo: lee la planilla con el dominio, saltea las filas
// ya cargadas (una fila es un solo bien por empresa, por su línea, anexo, página y fila), ubica las vías del anexo 1
// contra la red (`ConsultasDeRed`, a la fecha argentina de hoy), marca los duplicados contra el mismo archivo y lo ya
// cargado, y da de alta cada bien con su origen (`darDeAltaEnLaTransaccion`: audita y publica
// `bienes.bien-registrado`). Al final audita la importación y publica `bienes.anexo-importado` con el resumen.
// El nombre del archivo va una sola vez a la tabla reservada, con la importación; cada bien lleva el id de la importación
// (T1-499; Ley 25.326). El texto de las filas es la transcripción de los anexos públicos del PBCP: queda en claro.
//
// Contrato 5.2.7: nada se descarta en silencio. Lo que no se puede ubicar entra por línea, marcado; lo que repite otra
// fila entra con `duplicado_de`; lo que no se puede leer, lo ya cargado con otros datos y lo que no es un bien
// transferido (las filas de totales) quedan en el informe con su texto. Circular 5, consulta 111: rige el anexo III,
// así que lo que lista se carga; en Belgrano, la fila que nombra un equipo no confirmado queda observada.
//
// Autorización por recurso (contrato 7.2.10.2): los bienes son de la empresa de quien importa y de la línea del anexo;
// importar a una línea fuera de su alcance da 404 (`exigir` sobre la línea, sin ramal: quien está restringido a
// algunos ramales no importa un anexo entero).
import { createHash } from "node:crypto";
import { enTransaccion, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import type { Conexion } from "@crm/red-ferroviaria/contratos";
import { type DatosAnexoImportado, EVENTOS_DE_BIENES, type ResumenDeFilasDelAnexo } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  ANEXOS,
  type Anexo,
  analizarAnexo,
  type EntradaDelInforme,
  type FilaDelAnexo,
  ordenar,
} from "../dominio/anexos.ts";
import { type DatosDeBien, fechaArgentina, validarBien } from "../dominio/bienes.ts";
import { esTextoGuardable, MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  type DependenciasDeBienes,
  darDeAltaEnLaTransaccion,
  exigirLineaDeLaRed,
  recursoDe,
} from "./bienes.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

type Trx = Transaction<TablasDeBienes>;

/** Lo que pide la importación: la línea del PBCP, el anexo, el nombre del archivo y su contenido. */
export type DatosDeImportacionDeAnexo = {
  linea: string;
  anexo: Anexo;
  /** De qué archivo sale la transcripción (queda en el origen de cada bien). */
  archivo: string;
  /** La planilla del anexo (ver `analizarAnexo`): página y fila del PDF y las columnas del anexo. */
  contenido: string;
};

/** Cuántas filas de datos tenía el archivo y qué pasó con ellas. */
export type ResumenDeFilas = ResumenDeFilasDelAnexo;

/** El informe de una importación: el resumen, el bien de cada fila y lo que hay que mirar, con el texto original. */
export type InformeDeImportacion = {
  importacionId: string;
  empresaId: string;
  linea: string;
  anexo: Anexo;
  archivo: string;
  /** SHA-256 del contenido. */
  huella: string;
  filas: ResumenDeFilas;
  /** El bien de cada fila del archivo, en el orden del archivo; `nuevo` si lo dio de alta esta importación. */
  bienes: { pagina: number; fila: number; bienId: string; nuevo: boolean }[];
  entradas: EntradaDelInforme[];
};

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
/** El anexo más largo (380 inmuebles de San Martín) no llega a 200 kB transcripto. */
const LARGO_MAXIMO = 1_000_000;

const importacionInvalida = (errores: { campo: string; mensaje: string }[]) =>
  new ErrorDeDominio({
    codigo: "importacion-invalida",
    titulo: "La importación no se puede hacer",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores,
  });

function validar(entrada: DatosDeImportacionDeAnexo): DatosDeImportacionDeAnexo {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: { campo: string; mensaje: string }[] = [];
  if (typeof e.linea !== "string" || !RE_CODIGO.test(e.linea)) {
    errores.push({ campo: "linea", mensaje: "Código de la línea (belgrano, san-martin o urquiza)" });
  }
  if (!(ANEXOS as readonly unknown[]).includes(e.anexo)) {
    errores.push({ campo: "anexo", mensaje: "El anexo 1, 2 o 3 del PBCP" });
  }
  const archivo = typeof e.archivo === "string" ? e.archivo.trim() : "";
  if (archivo === "" || archivo.length > 200 || !esTextoGuardable(archivo)) {
    errores.push({ campo: "archivo", mensaje: "De qué archivo sale la transcripción (hasta 200 caracteres)" });
  }
  if (typeof e.contenido !== "string" || e.contenido.length > LARGO_MAXIMO) {
    errores.push({ campo: "contenido", mensaje: "El texto de la planilla, de hasta 1 MB" });
  }
  if (errores.length > 0) throw importacionInvalida(errores);
  return { ...entrada, archivo };
}

/** Lo que guarda la base de una fila ya cargada: su bien, su texto y sus marcas. */
type FilaYaCargada = {
  id: string;
  origen_pagina: number;
  origen_fila: number;
  origen_texto: string;
  duplicado_de: string | null;
  sin_ubicar_motivo: string | null;
};

/** Dos textos de la misma fila son la misma fila si sus celdas coinciden (sin espacios de más alrededor). */
const celdas = (texto: string) =>
  texto
    .split(";")
    .map((c) => c.trim())
    .join(";");

const observacion = (f: FilaDelAnexo, motivo: "sin-ubicar" | "duplicado", detalle: string, bienId: string) =>
  ({
    lineaDelArchivo: f.lineaDelArchivo,
    pagina: f.pagina,
    fila: f.fila,
    texto: f.texto,
    estado: "observada",
    motivo,
    detalle,
    bienId,
  }) satisfies EntradaDelInforme;

/**
 * Importa un anexo del PBCP de una línea y devuelve el informe. Rechaza una entrada inválida (`importacion-invalida`,
 * 422), un archivo sin el encabezado del anexo (`planilla-invalida`, 422), una línea fuera del alcance de quien
 * importa (404) y una línea que no está en la red (`linea-inexistente`, 422). Las filas con problemas no frenan la
 * importación: quedan en el informe.
 */
export async function importarAnexo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: DatosDeImportacionDeAnexo,
): Promise<InformeDeImportacion> {
  const { linea, anexo, archivo, contenido } = validar(entrada);
  const empresa = usuario.empresa;
  const importacionId = nuevoId("bim");
  exigir(usuario, "escribir", recursoDe(importacionId, empresa, { linea, ramal: null }));
  const analizado = analizarAnexo(anexo, contenido, linea);
  const huella = createHash("sha256").update(contenido, "utf8").digest("hex");
  const ahora = ahoraDe(deps);
  const hoy = fechaArgentina(ahora);

  return enTransaccion(deps.db, async (trx) => {
    // Dos importaciones del mismo anexo en paralelo se ordenan: la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.anexo/${empresa}/${linea}/${anexo}`}, 0))`.execute(
      trx,
    );
    await exigirLineaDeLaRed(trx, linea);
    const yaCargadas = await filasYaCargadas(trx, empresa, linea, anexo);
    const primeros = await primerosPorClave(
      trx,
      empresa,
      analizado.filas.map((f) => f.clave),
    );
    const lineaDelRamal = await lineasDeLosRamales(
      trx,
      analizado.filas.map((f) => f.ramal),
    );

    // Las observaciones de sin ubicar las vuelve a armar cada fila: las de la base en las ya cargadas.
    const entradas = analizado.entradas.filter((e) => e.motivo !== "sin-ubicar");
    const bienes: InformeDeImportacion["bienes"] = [];
    const resumen: ResumenDeFilas = {
      leidas: analizado.filas.length + analizado.entradas.filter((e) => e.estado !== "observada").length,
      cargadas: 0,
      yaCargadas: 0,
      sinUbicar: 0,
      duplicadas: 0,
      excluidas: analizado.entradas.filter((e) => e.estado === "excluida").length,
      rechazadas: analizado.entradas.filter((e) => e.estado === "rechazada").length,
    };
    const marcar = (f: FilaDelAnexo, bienId: string, sinUbicar: string | null, duplicadoDe: string | null) => {
      if (sinUbicar !== null) {
        resumen.sinUbicar += 1;
        entradas.push(observacion(f, "sin-ubicar", sinUbicar, bienId));
      }
      if (duplicadoDe !== null) {
        resumen.duplicadas += 1;
        entradas.push(observacion(f, "duplicado", `Repite el bien ${duplicadoDe} (${queRepite(f)})`, bienId));
      }
    };

    for (const f of analizado.filas) {
      const cargada = yaCargadas.get(`${f.pagina}/${f.fila}`);
      if (cargada) {
        if (celdas(cargada.origen_texto) === celdas(f.texto)) {
          resumen.yaCargadas += 1;
          bienes.push({ pagina: f.pagina, fila: f.fila, bienId: cargada.id, nuevo: false });
          marcar(f, cargada.id, cargada.sin_ubicar_motivo, cargada.duplicado_de);
        } else {
          resumen.rechazadas += 1;
          entradas.push({
            lineaDelArchivo: f.lineaDelArchivo,
            pagina: f.pagina,
            fila: f.fila,
            texto: f.texto,
            estado: "rechazada",
            motivo: "fila-ya-cargada-con-otros-datos",
            detalle:
              `La fila ${f.fila} de la página ${f.pagina} del anexo ${anexo} ya es el bien ${cargada.id}, ` +
              `cargado con «${cargada.origen_texto}»: un cambio se hace editando el bien`,
            bienId: cargada.id,
          });
        }
        continue;
      }

      const id = nuevoId("bie");
      const { datos, tramoId, sinUbicar } = await ubicar(trx, deps, f, { linea, hoy, lineaDelRamal });
      const duplicadoDe = f.clave === null ? null : (primeros.get(f.clave) ?? null);
      if (f.clave !== null && duplicadoDe === null) primeros.set(f.clave, id);
      await darDeAltaEnLaTransaccion(trx, {
        id,
        empresa,
        usuario,
        datos,
        tramoId,
        ahora,
        importacionId,
        origen: {
          origen_linea: linea,
          origen_anexo: anexo,
          origen_pagina: f.pagina,
          origen_fila: f.fila,
          origen_archivo: archivo,
          origen_texto: f.texto,
          latitud_impresa: f.coordenadasImpresas?.latitud ?? null,
          longitud_impresa: f.coordenadasImpresas?.longitud ?? null,
          clave_de_duplicado: f.clave,
          duplicado_de: duplicadoDe,
          sin_ubicar_motivo: sinUbicar,
        },
      });
      resumen.cargadas += 1;
      bienes.push({ pagina: f.pagina, fila: f.fila, bienId: id, nuevo: true });
      marcar(f, id, sinUbicar, duplicadoDe);
    }

    const informe: InformeDeImportacion = {
      importacionId,
      empresaId: empresa,
      linea,
      anexo,
      archivo,
      huella,
      filas: resumen,
      bienes,
      entradas: ordenar(entradas),
    };
    const datos: DatosAnexoImportado = {
      importacionId,
      empresaId: empresa,
      linea,
      anexo,
      // T1-499 (Ley 25.326): el nombre lo escribe quien importa y puede nombrar a una persona.
      archivo: MARCA_DE_RESERVADO,
      huella,
      filas: resumen,
      bienesNuevos: bienes.filter((b) => b.nuevo).map((b) => b.bienId),
      autor: actorDe(usuario),
    };
    await auditarSinTextos(trx, {
      de: "importacion",
      actor: actorDe(usuario),
      empresaId: empresa,
      accion: "crear",
      recurso: `bienes.importacion/${importacionId}`,
      despues: informe,
    });
    await publicar(trx, { ...EVENTOS_DE_BIENES.anexoImportado, datos });
    return informe;
  });
}

const queRepite = (f: FilaDelAnexo) =>
  f.clave?.startsWith("patente:") ? `misma patente ${f.clave.slice(8)}` : "mismo nombre y coordenadas";

/**
 * El bien de una fila, ubicado si se puede. Anexo 1: el ramal tiene que ser de la línea y el km caer en un tramo del
 * anexo I según RED a la fecha (REQ-BIE-008); si no, la vía queda sin ubicar, por línea, con el motivo. Lo que el
 * maestro no acepta como ubicación (un km fuera de rango, por ejemplo) también queda sin ubicar, con las faltas.
 */
async function ubicar(
  trx: Trx,
  deps: DependenciasDeBienes,
  f: FilaDelAnexo,
  contexto: { linea: string; hoy: string; lineaDelRamal: Map<string, string> },
): Promise<{ datos: DatosDeBien; tramoId: string | null; sinUbicar: string | null }> {
  const { linea, hoy, lineaDelRamal } = contexto;
  const base = { clase: "transferido", linea, tipo: f.tipo, descripcion: f.descripcion };
  const sinUbicar = (motivo: string) => ({
    datos: validarBien({ ...base, sinUbicar: true }, hoy),
    tramoId: null,
    sinUbicar: motivo,
  });
  if (f.sinUbicar !== null) return sinUbicar(f.sinUbicar);

  let datos: DatosDeBien;
  try {
    datos = validarBien({ ...base, ramal: f.ramal, km: f.km, coordenadas: f.coordenadas }, hoy);
  } catch (error) {
    if (error instanceof ErrorDeDominio) return sinUbicar(`El maestro no acepta la ubicación: ${error.message}`);
    throw error;
  }
  if (datos.ramal === null || datos.km === null) return { datos, tramoId: null, sinUbicar: null };

  const delRamal = lineaDelRamal.get(datos.ramal);
  if (delRamal !== linea) {
    return sinUbicar(
      delRamal === undefined
        ? `El ramal ${datos.ramal} no está en la red`
        : `El ramal ${datos.ramal} es de la línea ${delRamal}, no de ${linea}`,
    );
  }
  const ubicacion = await deps.consultasDeRed.tramo(trx as Conexion, { ramal: datos.ramal, km: datos.km, fecha: hoy });
  if (!ubicacion.dentro) {
    return sinUbicar(`El km ${datos.km} del ramal ${datos.ramal} no está en un tramo del anexo I al ${hoy}`);
  }
  return { datos, tramoId: ubicacion.tramo.tramoId, sinUbicar: null };
}

async function filasYaCargadas(
  trx: Trx,
  empresa: string,
  linea: string,
  anexo: Anexo,
): Promise<Map<string, FilaYaCargada>> {
  const filas = await trx
    .selectFrom("bienes.bienes")
    .select(["id", "origen_pagina", "origen_fila", "origen_texto", "duplicado_de", "sin_ubicar_motivo"])
    .where("empresa_id", "=", empresa)
    .where("origen_linea", "=", linea)
    .where("origen_anexo", "=", anexo)
    .execute();
  return new Map(filas.map((f) => [`${f.origen_pagina}/${f.origen_fila}`, f as FilaYaCargada]));
}

/**
 * El primer bien de la empresa con cada clave de duplicado (patente, o nombre y coordenadas), de cualquier línea o
 * anexo: el que no es duplicado de otro.
 */
async function primerosPorClave(trx: Trx, empresa: string, claves: (string | null)[]): Promise<Map<string, string>> {
  const buscadas = [...new Set(claves.filter((c): c is string => c !== null))];
  if (buscadas.length === 0) return new Map();
  const filas = await trx
    .selectFrom("bienes.bienes")
    .select(["id", "clave_de_duplicado"])
    .where("empresa_id", "=", empresa)
    .where("clave_de_duplicado", "in", buscadas)
    .where("duplicado_de", "is", null)
    .orderBy("registrado_en")
    .orderBy("id")
    .execute();
  const primeros = new Map<string, string>();
  for (const f of filas) {
    if (f.clave_de_duplicado !== null && !primeros.has(f.clave_de_duplicado)) primeros.set(f.clave_de_duplicado, f.id);
  }
  return primeros;
}

async function lineasDeLosRamales(trx: Trx, ramales: (string | null)[]): Promise<Map<string, string>> {
  const buscados = [...new Set(ramales.filter((r): r is string => r !== null))];
  if (buscados.length === 0) return new Map();
  const { rows } = await sql<{ id: string; linea: string }>`
    select id, linea from red.ramales where id = any(${buscados}::text[])`.execute(trx);
  return new Map(rows.map((r) => [r.id, r.linea]));
}
