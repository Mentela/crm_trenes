// Informe de investigación interna y cierre del suceso (T1-30; REQ-SUC-009). Las reglas están en
// `dominio/investigacion.ts`; acá, en una transacción, se carga y se autoriza el suceso del que cuelga todo (por su id
// o por el del informe; contrato 7.2.10.2: lo que el usuario no ve responde 404), se escribe, se audita y se publica.
//
// - Técnico 8.3.3 y 8.3.4; contrato 7.6.4.2 y 7.6.4.3: la investigación interna termina en un informe con las causas,
//   las medidas correctivas y su cronograma (las medidas de origen «investigación» de `aplicacion/medidas.ts`). Se
//   completa mientras no está firmado; firmado guarda la huella SHA-256 de lo firmado y no cambia más.
// - Técnico 8.3: el suceso se cierra normalizado, con el informe firmado y el expediente presentado y completo para el
//   cierre. Que cerrado no cambie más (la base lo rechaza) es una decisión nuestra: ningún artículo lo pide.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { validarEmpresaQueFirma } from "../dominio/expediente.ts";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import { validarCierre, validarFirmaDelInforme } from "../dominio/investigacion.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import { fotosDeSucesos, registrarCambiosDelInformado } from "./cambiosDelInformado.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { recursoDe, type SucesoDelExpediente, sucesoAutorizado } from "./delSuceso.ts";
import { expedienteParaElCierre } from "./expediente.ts";
import { reservadosPara } from "./reservasAMano.ts";
import { consultaDeSucesos, type DependenciasDeSucesos, fotoDe, sucesoDe } from "./sucesos.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const INFORME = "Informe de investigación";
const recursoDelInforme = (id: string) => `sucesos.informe-de-investigacion/${id}`;
const recursoDelSuceso = (id: string) => `sucesos.suceso/${id}`;

export type DatosDelInforme = {
  causas?: string[];
  conclusiones?: string | null;
  /** Si no hacen falta medidas correctivas, por qué (REQ-SUC-009). */
  fundamentoSinMedidas?: string | null;
};

export type CambiosDelInforme = DatosDelInforme & { version: number };

/** Una medida del cronograma del informe: lo que se firma de ella. */
export type MedidaDelCronograma = { id: string; descripcion: string; responsable: string; vence: string };

export type InformeDeInvestigacion = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  causas: string[];
  conclusiones: string | null;
  fundamentoSinMedidas: string | null;
  /** Las medidas de la investigación propia, por vencimiento: el cronograma del informe. */
  cronograma: MedidaDelCronograma[];
  firmado: boolean;
  firmadoPor: string | null;
  firmadoEn: string | null;
  /** SHA-256 de lo firmado (causas, conclusiones, fundamento y cronograma). Null sin firmar, o si algo salió «[reservado]». */
  huella: string | null;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

export type SucesoCerrado = {
  sucesoId: string;
  numero: string;
  estado: "cerrado";
  cerradoEn: string;
  cerradoPor: string;
  informeId: string;
  /** La versión nueva del suceso. */
  version: number;
};

export type FiltroDeInformes = {
  linea?: string;
  ramal?: string;
  firmado?: boolean;
  despuesDe?: string;
  limite?: number;
};

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

const textoONulo = (valor: string | null | undefined) => (typeof valor === "string" && valor.trim()) || null;

/** Las causas sin espacios de más ni vacías. Una causa en blanco es un error de carga: 422. */
function causasDe(causas: readonly string[]): string[] {
  const errores = causas
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.trim() === "")
    .map(({ i }) => ({ campo: `causas/${i}`, mensaje: "Una causa no puede estar vacía" }));
  if (errores.length) throw new ErrorDeDominio({ codigo: "validacion", titulo: "El informe no es válido", errores });
  return causas.map((c) => c.trim());
}

const consultaDeInformes = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.informes_de_investigacion as i")
    .innerJoin("sucesos.sucesos as s", "s.id", "i.suceso_id")
    .select([
      "i.id",
      "i.suceso_id",
      "i.causas",
      "i.conclusiones",
      "i.fundamento_sin_medidas",
      "i.version",
      "i.firmado_por",
      "i.firmado_en",
      "i.huella",
      "i.registrado_por",
      "i.registrado_en",
      "i.actualizado_en",
      "s.numero",
      "s.linea",
      "s.ramal",
    ]);

type FilaDeInforme = Awaited<ReturnType<ReturnType<typeof consultaDeInformes>["executeTakeFirstOrThrow"]>>;

/** El cronograma de cada informe, en una sola consulta (sin una por fila en los listados). */
async function cronogramasDe(db: Db | Trx, informes: readonly string[]) {
  const porInforme = new Map<string, MedidaDelCronograma[]>();
  if (!informes.length) return porInforme;
  const filas = await db
    .selectFrom("sucesos.medidas_del_suceso")
    .select(["id", "informe_id", "descripcion", "responsable", sql<string>`vence::text`.as("vence")])
    .where("informe_id", "in", informes)
    .orderBy("vence")
    .orderBy("id")
    .execute();
  for (const f of filas) {
    const lista = porInforme.get(f.informe_id as string) ?? [];
    lista.push({ id: f.id, descripcion: f.descripcion, responsable: f.responsable, vence: f.vence });
    porInforme.set(f.informe_id as string, lista);
  }
  return porInforme;
}

const informeDe = (f: FilaDeInforme, cronograma: MedidaDelCronograma[]): InformeDeInvestigacion => ({
  id: f.id,
  sucesoId: f.suceso_id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  causas: f.causas,
  conclusiones: f.conclusiones,
  fundamentoSinMedidas: f.fundamento_sin_medidas,
  cronograma,
  firmado: f.firmado_en !== null,
  firmadoPor: f.firmado_por,
  firmadoEn: f.firmado_en ? iso(f.firmado_en) : null,
  huella: f.huella,
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

async function armarInformes(db: Db | Trx, filas: readonly FilaDeInforme[]) {
  const cronogramas = await cronogramasDe(
    db,
    filas.map((f) => f.id),
  );
  return filas.map((f) => informeDe(f, cronogramas.get(f.id) ?? []));
}

async function leerInformeDe(db: Db | Trx, informeId: string): Promise<InformeDeInvestigacion> {
  const fila = await consultaDeInformes(db).where("i.id", "=", informeId).executeTakeFirstOrThrow();
  const [informe] = await armarInformes(db, [fila]);
  return informe as InformeDeInvestigacion;
}

/**
 * Ley 25.326, art. 10: las causas y las medidas del cronograma reservadas a mano salen «[reservado]» a quien no ve el original
 * (T1-494). La huella se arma con esos textos y permitiría probarlos: en ese caso tampoco sale.
 */
async function conLoReservado(
  db: Db | Trx,
  usuario: Usuario,
  informes: InformeDeInvestigacion[],
): Promise<InformeDeInvestigacion[]> {
  const reservados = await reservadosPara(
    db,
    usuario,
    informes.map((i) => i.sucesoId),
  );
  if (!reservados) return informes;
  return informes.map((i) => {
    const tapaCausa = (c: string) => reservados.causa(i.sucesoId, c);
    const tapaMedida = (m: MedidaDelCronograma) => reservados.medida(m.id);
    if (!i.causas.some(tapaCausa) && !i.cronograma.some(tapaMedida)) return i;
    return {
      ...i,
      causas: i.causas.map((c) => (tapaCausa(c) ? MARCA_DE_RESERVADO : c)),
      cronograma: i.cronograma.map((m) => (tapaMedida(m) ? { ...m, descripcion: MARCA_DE_RESERVADO } : m)),
      huella: null,
    };
  });
}

const paraElUsuario = async (db: Db | Trx, usuario: Usuario, informe: InformeDeInvestigacion) =>
  (await conLoReservado(db, usuario, [informe]))[0] as InformeDeInvestigacion;

/** JSON con las claves ordenadas: el mismo informe da siempre la misma huella. */
export function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor && typeof valor === "object") {
    const entradas = Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${canonico(v)}`).join(",")}}`;
  }
  return JSON.stringify(valor ?? null);
}

/** SHA-256 de lo que se firma del informe: causas, conclusiones, fundamento y cronograma (técnico 8.3.4). */
export const huellaDelInforme = (
  i: Pick<InformeDeInvestigacion, "causas" | "conclusiones" | "fundamentoSinMedidas" | "cronograma">,
) =>
  createHash("sha256")
    .update(
      canonico({
        causas: i.causas,
        conclusiones: i.conclusiones,
        fundamentoSinMedidas: i.fundamentoSinMedidas,
        cronograma: i.cronograma,
      }),
    )
    .digest("hex");

/**
 * Un informe por su id, bloqueado para escribir, con su suceso ya autorizado; 404 con el id del informe si no lo ve. Bloquea
 * primero el suceso (FOR KEY SHARE) y después el informe, como el cierre (`cerrarSuceso`): el valor anterior de un texto que
 * se edita toma el suceso por su clave foránea (T1-473), y en el otro orden los dos se trabarían.
 */
async function informeParaEscribir(trx: Trx, usuario: Usuario, informeId: string) {
  const consulta = () =>
    trx
      .selectFrom("sucesos.informes_de_investigacion")
      .select(["id", "suceso_id", "version", "firmado_en"])
      .where("id", "=", informeId);
  const libre = await consulta().executeTakeFirst();
  if (!libre) throw noEncontrado(INFORME, informeId);
  const pedido = { tipo: INFORME, id: informeId };
  const suceso = await sucesoAutorizado(trx, usuario, "escribir", libre.suceso_id, pedido, "compartir");
  // Un informe no se borra ni cambia de suceso.
  const fila = await consulta().forUpdate().executeTakeFirstOrThrow();
  return { fila, suceso };
}

async function estadoDelSuceso(db: Db | Trx, sucesoId: string) {
  const { estado } = await db
    .selectFrom("sucesos.sucesos")
    .select("estado")
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  return estado;
}

const sucesoCerrado = () => conflicto("El suceso está cerrado", "Un suceso cerrado no cambia más");

/**
 * Técnico 8.3.3 y contrato 7.6.4.2: registra el informe de la investigación interna del suceso (uno por suceso), sin
 * firmar. Las causas, las conclusiones y el fundamento se completan hasta firmarlo.
 */
export async function registrarInforme(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  datos: DatosDelInforme,
): Promise<InformeDeInvestigacion> {
  return enTransaccion(deps.db, async (trx) => {
    await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    if ((await estadoDelSuceso(trx, sucesoId)) === "cerrado") throw sucesoCerrado();
    const id = nuevoId("inv");
    await sinDuplicado(
      trx
        .insertInto("sucesos.informes_de_investigacion")
        .values({
          id,
          suceso_id: sucesoId,
          causas: JSON.stringify(causasDe(datos.causas ?? [])),
          conclusiones: textoONulo(datos.conclusiones),
          fundamento_sin_medidas: textoONulo(datos.fundamentoSinMedidas),
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      "El suceso ya tiene su informe de investigación: completalo",
    );
    const informe = await leerInformeDe(trx, id);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelInforme(id),
      despues: auditado("informeDeInvestigacion", informe),
    });
    return informe;
  });
}

/** Completa o corrige el informe mientras no está firmado (con la `version` que se leyó; 409 si cambió). */
export async function editarInforme(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  informeId: string,
  cambios: CambiosDelInforme,
): Promise<InformeDeInvestigacion> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await informeParaEscribir(trx, usuario, informeId);
    if (fila.firmado_en) throw conflicto("El informe está firmado", "Lo firmado no cambia (técnico 8.3.4)");
    if (cambios.version !== fila.version) throw versionCambiada();
    const anterior = await leerInformeDe(trx, informeId);
    await trx
      .updateTable("sucesos.informes_de_investigacion")
      .set({
        ...(cambios.causas === undefined ? {} : { causas: JSON.stringify(causasDe(cambios.causas)) }),
        ...(cambios.conclusiones === undefined ? {} : { conclusiones: textoONulo(cambios.conclusiones) }),
        ...(cambios.fundamentoSinMedidas === undefined
          ? {}
          : { fundamento_sin_medidas: textoONulo(cambios.fundamentoSinMedidas) }),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", informeId)
      .execute();
    const informe = await leerInformeDe(trx, informeId);
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoDelInforme(informeId),
      de: "informeDeInvestigacion",
      origen: { tabla: "informes_de_investigacion", id: informeId },
      dueno: { sucesoId: suceso.id },
      antes: anterior,
      despues: informe,
    });
    return paraElUsuario(trx, usuario, informe);
  });
}

/**
 * REQ-SUC-009 (técnico 8.3.4; contrato 7.6.4.3): firma el informe con al menos una causa y su cronograma de medidas
 * (o el fundamento de por qué no hacen falta). Lo firma un usuario `concesionario` de la empresa del suceso
 * (`validarEmpresaQueFirma`). A diferencia de las firmas del expediente (T1-91), no exige un cargo: el catálogo del
 * ADR 0013 no dice qué cargo firma el informe de investigación. Guarda la huella de lo firmado; después no cambia.
 */
export async function firmarInforme(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  informeId: string,
  pedido: { version: number },
): Promise<InformeDeInvestigacion> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await informeParaEscribir(trx, usuario, informeId);
    if (fila.firmado_en) throw conflicto("El informe ya está firmado", "Se firma una sola vez");
    if (pedido.version !== fila.version) throw versionCambiada();
    validarEmpresaQueFirma(
      "concesionario",
      { empresa: usuario.empresa, roles: usuario.roles },
      { empresaDelSuceso: suceso.empresa_id, empresaOperadora: null },
    );
    const anterior = await leerInformeDe(trx, informeId);
    validarFirmaDelInforme({
      causas: anterior.causas,
      fundamentoSinMedidas: anterior.fundamentoSinMedidas,
      medidas: anterior.cronograma.length,
    });
    const ahora = ahoraDe(deps);
    await trx
      .updateTable("sucesos.informes_de_investigacion")
      .set({
        firmado_por: actorDe(usuario),
        firmado_en: ahora,
        huella: huellaDelInforme(anterior),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", informeId)
      .execute();
    const informe = await leerInformeDe(trx, informeId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "firmar",
      recurso: recursoDelInforme(informeId),
      antes: { version: anterior.version, firmadoEn: null },
      // Sin la huella: se arma con los textos del informe y está en su tabla, que no cambia después de la firma (T1-471).
      despues: { version: informe.version, firmadoEn: informe.firmadoEn },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.informeDeInvestigacionFirmado,
      datos: {
        ...recursoDe(suceso),
        informeId,
        firmadoEn: informe.firmadoEn as string,
        causas: informe.causas.length,
        medidas: informe.cronograma.map((m) => m.id),
      },
    });
    return paraElUsuario(trx, usuario, informe);
  });
}

/** El informe de investigación del suceso, si el usuario lo ve; 404 si no existe todavía. */
export async function informeDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<InformeDeInvestigacion> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await consultaDeInformes(deps.db).where("i.suceso_id", "=", sucesoId).executeTakeFirst();
  if (!fila) throw noEncontrado(INFORME, sucesoId);
  const [informe] = await armarInformes(deps.db, [fila]);
  return paraElUsuario(deps.db, usuario, informe as InformeDeInvestigacion);
}

/** Un informe por su id: se carga el suceso del que cuelga y se autoriza antes de devolverlo. */
export async function leerInforme(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  informeId: string,
): Promise<InformeDeInvestigacion> {
  const fila = await consultaDeInformes(deps.db).where("i.id", "=", informeId).executeTakeFirst();
  if (!fila) throw noEncontrado(INFORME, informeId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: INFORME, id: informeId });
  const [informe] = await armarInformes(deps.db, [fila]);
  return paraElUsuario(deps.db, usuario, informe as InformeDeInvestigacion);
}

/** Los informes que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarInformes(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeInformes = {},
): Promise<{ informes: InformeDeInvestigacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeInformes(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.firmado !== undefined) {
    consulta = consulta.where("i.firmado_en", filtro.firmado ? "is not" : "is", null);
  }
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    informes: await conLoReservado(deps.db, usuario, await armarInformes(deps.db, pagina)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * REQ-SUC-009 y técnico 8.3: cierra el suceso normalizado con el informe de investigación firmado y el expediente
 * presentado y completo para el cierre (con la `version` del suceso que se leyó). Lanza 422 con todo lo que falta.
 */
export async function cerrarSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  pedido: { version: number },
): Promise<SucesoCerrado> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso: SucesoDelExpediente = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    const fila = await consultaDeSucesos(trx).where("s.id", "=", sucesoId).forUpdate().executeTakeFirstOrThrow();
    if (pedido.version !== fila.version) throw versionCambiada();
    const informe = await trx
      .selectFrom("sucesos.informes_de_investigacion")
      .select(["id", "firmado_en"])
      .where("suceso_id", "=", sucesoId)
      .forShare()
      .executeTakeFirst();
    validarCierre({
      estado: fila.estado,
      informe: informe ? { firmado: informe.firmado_en !== null } : null,
      expediente: await expedienteParaElCierre(trx, suceso),
    });
    const anterior = sucesoDe(fila);
    const antes = await fotosDeSucesos(trx, [sucesoId]);
    const ahora = ahoraDe(deps);
    await trx
      .updateTable("sucesos.sucesos")
      .set({
        estado: "cerrado",
        cerrado_en: ahora,
        cerrado_por: actorDe(usuario),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", sucesoId)
      .execute();
    await registrarCambiosDelInformado(trx, antes);
    const cerrado = sucesoDe(await consultaDeSucesos(trx).where("s.id", "=", sucesoId).executeTakeFirstOrThrow());
    const informeId = (informe as { id: string }).id;
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "cerrar",
      recurso: recursoDelSuceso(sucesoId),
      antes: { estado: anterior.estado, version: anterior.version },
      despues: { estado: cerrado.estado, version: cerrado.version, cerradoEn: iso(ahora), informeId },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoCerrado,
      datos: { ...recursoDe(suceso), cerradoEn: iso(ahora), informeId },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoActualizado,
      datos: { ...fotoDe(cerrado), cambios: ["estado"] },
    });
    return {
      sucesoId,
      numero: cerrado.numero,
      estado: "cerrado",
      cerradoEn: iso(ahora),
      cerradoPor: actorDe(usuario),
      informeId,
      version: cerrado.version,
    };
  });
}
