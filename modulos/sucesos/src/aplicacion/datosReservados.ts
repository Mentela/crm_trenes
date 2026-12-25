// Lectura auditada de los datos reservados del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; SO-001 IV.3.1.2 b y
// IV.3.1.4; SO-PE-001 V.2.1, V.3.3.5 a V.3.3.8 y V.3.4 a V.3.7, formularios /03, /06 y /07; Ley 25.326, arts. 9 y 10).
// Es el único caso de uso que lee `personas_del_suceso`, el contenido de los documentos reservados (el informe /03 y la
// denuncia), `pedidos_de_informe_reservados` y `descargos_reservados`, que los demás solo escriben o cuentan.
//
// Exige el rol `datos_reservados` por nombre (T1-86; 403) además de uno que permita leer, y el motivo (422). Después
// carga el suceso y llama `exigir(usuario, "leer", { tipo, id, empresa, linea, ramal })` (contrato 7.2.10.2): lo que
// no ve, 404 con el id pedido. La lectura y su auditoría van en la misma transacción: si no se audita, no se lee.
import { enTransaccion } from "@crm/db";
import { rolPermite, tieneRol, type Usuario } from "@crm/identidad";
import { prohibido } from "@crm/nucleo";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { camposLeidos, validarMotivoDeLectura } from "../dominio/datosReservados.ts";
import { DOCUMENTOS_DEL_EXPEDIENTE, DOCUMENTOS_RESERVADOS, type TipoDeDocumento } from "../dominio/expediente.ts";
import { actorDe, type DependenciasDelPlan, iso, type Trx } from "./comun.ts";
import { sucesoAutorizado } from "./delSuceso.ts";
import { auditarAcceso } from "./textosDeLaAuditoria.ts";

type RolDeLaPersona = TablasDeSucesos["sucesos.personas_del_suceso"]["rol"];

/** Una persona del suceso con sus datos reservados: testigo, víctima, conductor, quien socorrió o personal. */
export type PersonaReservada = {
  id: string;
  rol: RolDeLaPersona;
  nombre: string | null;
  documento: string | null;
  legajo: string | null;
  domicilio: string | null;
  contacto: string | null;
  lesiones: string | null;
  registradaEn: string;
};

/** Un documento reservado del expediente (el /03 o la denuncia) con todas sus versiones, de la primera a la vigente. */
export type DocumentoReservado = {
  id: string;
  tipo: TipoDeDocumento;
  nombre: string;
  formulario: string;
  versiones: {
    numero: number;
    contenido: Record<string, unknown>;
    huella: string;
    motivo: string | null;
    registradaEn: string;
  }[];
};

/** Un pedido de informe (/06) con el agente y lo que se le pidió, y su descargo (/07), si llegó. */
export type PedidoReservado = {
  id: string;
  notificadoEn: string;
  agente: { nombre: string | null; legajo: string | null };
  contenido: Record<string, unknown>;
  huella: string;
  descargo: {
    id: string;
    firmadoEn: string;
    recibidoEn: string;
    contenido: Record<string, unknown>;
    huella: string;
  } | null;
};

export type DatosReservadosDelSuceso = {
  sucesoId: string;
  personas: PersonaReservada[];
  documentos: DocumentoReservado[];
  pedidosDeInforme: PedidoReservado[];
};

const recursoDeLaLectura = (sucesoId: string) => `sucesos.datos-reservados/${sucesoId}`;

/** Ley 25.326: sin el rol `datos_reservados` (y uno que permita leer), nada; ni siquiera se carga el suceso. */
function exigirRolDeDatosReservados(usuario: Usuario) {
  if (!tieneRol(usuario, "datos_reservados") || !rolPermite(usuario, "leer")) {
    throw prohibido("Ver los datos reservados del suceso exige el rol de datos reservados (Ley 25.326)");
  }
}

async function personasDe(trx: Trx, sucesoId: string): Promise<PersonaReservada[]> {
  const filas = await trx
    .selectFrom("sucesos.personas_del_suceso")
    .select(["id", "rol", "nombre", "documento", "legajo", "domicilio", "contacto", "lesiones", "registrado_en"])
    .where("suceso_id", "=", sucesoId)
    .orderBy("registrado_en")
    .orderBy("id")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    rol: f.rol,
    nombre: f.nombre,
    documento: f.documento,
    legajo: f.legajo,
    domicilio: f.domicilio,
    contacto: f.contacto,
    lesiones: f.lesiones,
    registradaEn: iso(f.registrado_en),
  }));
}

async function documentosDe(trx: Trx, sucesoId: string): Promise<DocumentoReservado[]> {
  const documentos = await trx
    .selectFrom("sucesos.documentos_del_suceso")
    .select(["id", "tipo"])
    .where("suceso_id", "=", sucesoId)
    .where("tipo", "in", [...DOCUMENTOS_RESERVADOS])
    .orderBy("registrado_en")
    .orderBy("id")
    .execute();
  if (documentos.length === 0) return [];
  const versiones = await trx
    .selectFrom("sucesos.versiones_de_documento")
    .select(["documento_id", "numero", "contenido", "huella", "motivo", "registrado_en"])
    .where(
      "documento_id",
      "in",
      documentos.map((d) => d.id),
    )
    .orderBy("documento_id")
    .orderBy("numero")
    .execute();
  return documentos.map((d) => ({
    id: d.id,
    tipo: d.tipo,
    nombre: DOCUMENTOS_DEL_EXPEDIENTE[d.tipo].nombre,
    formulario: DOCUMENTOS_DEL_EXPEDIENTE[d.tipo].formulario,
    versiones: versiones
      .filter((v) => v.documento_id === d.id)
      .map((v) => ({
        numero: v.numero,
        contenido: v.contenido,
        huella: v.huella,
        motivo: v.motivo,
        registradaEn: iso(v.registrado_en),
      })),
  }));
}

async function pedidosDe(trx: Trx, sucesoId: string): Promise<PedidoReservado[]> {
  const filas = await trx
    .selectFrom("sucesos.pedidos_de_informe as p")
    .innerJoin("sucesos.pedidos_de_informe_reservados as pr", "pr.pedido_id", "p.id")
    .leftJoin("sucesos.descargos_de_pedido as d", "d.pedido_id", "p.id")
    .leftJoin("sucesos.descargos_reservados as dr", "dr.descargo_id", "d.id")
    .select([
      "p.id",
      "p.notificado_en",
      "pr.agente_nombre",
      "pr.agente_legajo",
      "pr.contenido",
      "pr.huella",
      "d.id as descargo_id",
      "d.firmado_en",
      "d.recibido_en",
      "dr.contenido as descargo_contenido",
      "dr.huella as descargo_huella",
    ])
    .where("p.suceso_id", "=", sucesoId)
    .orderBy("p.notificado_en")
    .orderBy("p.id")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    notificadoEn: iso(f.notificado_en),
    agente: { nombre: f.agente_nombre, legajo: f.agente_legajo },
    contenido: f.contenido,
    huella: f.huella,
    descargo:
      f.descargo_id && f.firmado_en && f.recibido_en && f.descargo_contenido && f.descargo_huella
        ? {
            id: f.descargo_id,
            firmadoEn: iso(f.firmado_en),
            recibidoEn: iso(f.recibido_en),
            contenido: f.descargo_contenido,
            huella: f.descargo_huella,
          }
        : null,
  }));
}

/**
 * Los datos reservados del suceso (REQ-SUC-007 y REQ-SUC-024): testigos, víctimas y lesiones; el informe /03 y la
 * denuncia con todas sus versiones; los pedidos de informe con el agente y lo pedido, y sus descargos. Cada lectura
 * queda en la auditoría con el usuario, el suceso y los campos que salieron, nunca con sus valores, y con el id de la fila
 * que guarda el motivo.
 */
export async function leerDatosReservados(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  motivo: string | null | undefined,
): Promise<DatosReservadosDelSuceso> {
  exigirRolDeDatosReservados(usuario);
  const motivoValido = validarMotivoDeLectura(motivo);
  return enTransaccion(deps.db, async (trx) => {
    // Carga el suceso y exige el alcance del usuario sobre su empresa, línea y ramal; si no lo ve, 404.
    await sucesoAutorizado(trx, usuario, "leer", sucesoId);
    const datos: DatosReservadosDelSuceso = {
      sucesoId,
      personas: await personasDe(trx, sucesoId),
      documentos: await documentosDe(trx, sucesoId),
      pedidosDeInforme: await pedidosDe(trx, sucesoId),
    };
    await auditarAcceso(trx, {
      actor: actorDe(usuario),
      accion: "leer",
      recurso: recursoDeLaLectura(sucesoId),
      sucesoId,
      // El motivo es texto libre: va a su tabla y la auditoría lleva el id (T1-473).
      textos: { motivo: motivoValido },
      // Ley 25.326: los nombres de los campos leídos, nunca sus valores ni una huella suya.
      despues: { sucesoId, campos: camposLeidos(datos) },
    });
    return datos;
  });
}
