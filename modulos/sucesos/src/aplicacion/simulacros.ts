// Casos de uso de los simulacros del PRE (REQ-SUC-021; contrato 7.6.2.4; técnico 8.1.5): fecha, escenario,
// participantes (operadores y organismos), resultados y acciones derivadas con evidencia. El simulacro ocurre en un
// lugar: ramal y km. Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige la
// línea y el ramal; la lectura y la edición cargan el simulacro y llaman `exigir`; si la edición cambia la línea o el
// ramal, también se exige la ubicación nueva. La empresa no cambia nunca.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosSimulacro, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { type DatosDeSimulacro, erroresDeSimulacro, exigirSinErrores } from "../dominio/planDeRespuesta.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  camposCambiados,
  comoTexto,
  condicionDe,
  conservarDe,
  cursorPorFecha,
  type Db,
  type DependenciasDelPlan,
  definidos,
  despuesDelCursor,
  exigirAlta,
  hoyDe,
  iso,
  leerCursorPorFecha,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const TIPO = "Simulacro";
const recurso = (id: string) => `sucesos.simulacro/${id}`;

export type CambiosDeSimulacro = Partial<DatosDeSimulacro> & { version: number };

export type Simulacro = DatosDeSimulacro & {
  id: string;
  empresaId: string;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

function consultaDeSimulacros(db: Db | Trx) {
  return db
    .selectFrom("sucesos.simulacros_del_pre as s")
    .select([
      "s.id",
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "s.km",
      comoTexto("s", "fecha"),
      "s.escenario",
      "s.participantes",
      "s.resultados",
      "s.acciones",
      comoTexto("s", "conservar_hasta"),
      "s.version",
      "s.registrado_por",
      "s.registrado_en",
      "s.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeSimulacros>["executeTakeFirstOrThrow"]>>;

const datosDe = (f: Fila): DatosDeSimulacro => ({
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  fecha: f.fecha,
  escenario: f.escenario,
  participantes: f.participantes,
  resultados: f.resultados,
  acciones: f.acciones,
});

const simulacroDe = (f: Fila): Simulacro => ({
  id: f.id,
  empresaId: f.empresa_id,
  ...datosDe(f),
  conservarHasta: f.conservar_hasta,
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

const alcanceDe = (f: { id: string; empresa_id: string; linea: string; ramal: string }) => ({
  tipo: TIPO,
  id: f.id,
  empresa: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
});

/** Lo que se publica: sin ningún texto escrito a mano, que puede nombrar a una persona (Ley 25.326; T1-456). */
const publicado = (s: Simulacro): DatosSimulacro => ({
  simulacroId: s.id,
  empresaId: s.empresaId,
  linea: s.linea,
  ramal: s.ramal,
  km: s.km,
  fecha: s.fecha,
  participantes: s.participantes.map((p) => ({ tipo: p.tipo })),
  accionesPendientes: s.acciones.filter((a) => a.estado === "pendiente").length,
  version: s.version,
});

/** Normaliza lo que entra (espacios, evidencia sin huella) antes de validar y guardar. */
function normalizar(datos: DatosDeSimulacro): DatosDeSimulacro {
  return {
    linea: datos.linea,
    ramal: datos.ramal,
    km: datos.km,
    fecha: datos.fecha,
    escenario: datos.escenario.trim(),
    participantes: datos.participantes.map((p) => ({ tipo: p.tipo, nombre: p.nombre.trim() })),
    resultados: datos.resultados.trim(),
    acciones: datos.acciones.map((a) => ({
      descripcion: a.descripcion.trim(),
      responsable: a.responsable.trim(),
      vence: a.vence ?? null,
      estado: a.estado,
      evidencia: a.evidencia ? { referencia: a.evidencia.referencia.trim(), huella: a.evidencia.huella ?? null } : null,
    })),
  };
}

const columnas = (d: DatosDeSimulacro) => ({
  linea: d.linea,
  ramal: d.ramal,
  km: d.km,
  fecha: d.fecha,
  escenario: d.escenario,
  participantes: JSON.stringify(d.participantes),
  resultados: d.resultados,
  acciones: JSON.stringify(d.acciones),
});

/** Alta de un simulacro (REQ-SUC-021). */
export async function registrarSimulacro(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  entrada: DatosDeSimulacro,
): Promise<Simulacro> {
  const datos = normalizar(entrada);
  exigirSinErrores(erroresDeSimulacro(datos, hoyDe(deps)), "El simulacro");
  const empresa = exigirAlta(usuario, { linea: datos.linea, ramal: datos.ramal });
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("sim");
    await trx
      .insertInto("sucesos.simulacros_del_pre")
      .values({
        id,
        empresa_id: empresa,
        ...columnas(datos),
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const simulacro = simulacroDe(await consultaDeSimulacros(trx).where("s.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditado("simulacro", simulacro),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.simulacroRegistrado, datos: publicado(simulacro) });
    return simulacro;
  });
}

/** Un simulacro por id, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerSimulacro(deps: DependenciasDelPlan, usuario: Usuario, id: string): Promise<Simulacro> {
  const fila = await consultaDeSimulacros(deps.db).where("s.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return simulacroDe(fila);
}

export type FiltroDeSimulacros = {
  linea?: string;
  ramal?: string;
  empresa?: string;
  despuesDe?: string;
  limite?: number;
};

/** Los simulacros que el usuario puede ver, del más reciente al más viejo por su fecha, de a páginas (T1-155). */
export async function listarSimulacros(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeSimulacros = {},
): Promise<{ simulacros: Simulacro[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeSimulacros(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("s.fecha", "desc")
    .orderBy("s.id", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.empresa) consulta = consulta.where("s.empresa_id", "=", filtro.empresa);
  if (filtro.despuesDe !== undefined) {
    consulta = consulta.where(despuesDelCursor("s", "fecha", leerCursorPorFecha(filtro.despuesDe, "sim")));
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    simulacros: pagina.map(simulacroDe),
    siguiente: filas.length > limite && ultimo ? cursorPorFecha(ultimo.fecha, ultimo.id) : null,
  };
}

/**
 * Edición de un simulacro (completar resultados, cumplir acciones con su evidencia, corregir la ubicación). La empresa
 * no cambia nunca; si cambian la línea o el ramal, el usuario también tiene que poder escribir en la ubicación nueva.
 * Con una versión vieja, 409.
 */
export async function editarSimulacro(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeSimulacro,
): Promise<Simulacro> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeSimulacros(trx).where("s.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();

    // Normalizado como lo nuevo: el JSON de la base no conserva el orden de las claves.
    const antes = normalizar(datosDe(fila));
    const { version: _, ...pedidos } = cambios;
    const despues = normalizar({ ...antes, ...definidos(pedidos) });
    exigirSinErrores(erroresDeSimulacro(despues, hoyDe(deps)), "El simulacro");
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return simulacroDe(fila);
    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(
        usuario,
        "escribir",
        alcanceDe({ id, empresa_id: fila.empresa_id, linea: despues.linea, ramal: despues.ramal }),
      );
    }

    const anterior = simulacroDe(fila);
    await trx
      .updateTable("sucesos.simulacros_del_pre")
      .set({ ...columnas(despues), version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const simulacro = simulacroDe(await consultaDeSimulacros(trx).where("s.id", "=", id).executeTakeFirstOrThrow());
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      de: "simulacro",
      origen: { tabla: "simulacros_del_pre", id },
      dueno: { empresaId: simulacro.empresaId, linea: simulacro.linea, ramal: simulacro.ramal },
      antes: anterior,
      despues: simulacro,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.simulacroActualizado,
      datos: { ...publicado(simulacro), cambios: cambiados },
    });
    return simulacro;
  });
}
