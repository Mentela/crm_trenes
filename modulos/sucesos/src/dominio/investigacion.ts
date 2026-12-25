// Investigación del suceso, medidas correctivas y cierre (T1-30; REQ-SUC-009 y REQ-SUC-013). Reglas puras: los casos
// de uso de `aplicacion/investigacion.ts` las aplican dentro de la transacción.
//
// - Técnico 8.3.3 y 8.3.4; contrato 7.6.4.2 y 7.6.4.3: cada investigación interna termina en un informe con las
//   causas, las medidas correctivas y su cronograma (cada medida con responsable y vencimiento).
// - Técnico 8.2.1 y 8.3.5; contrato 7.6.3.1 y 7.6.4.4: se aplican las medidas de los informes y las que pidan la
//   CNRT, la JST u otra autoridad, en el plazo que fijen o en uno razonable, y se verifica con evidencia documental que
//   se aplicaron y son eficaces.
// - Técnico 8.3: el suceso se cierra con la investigación concluida (informe firmado) y el expediente presentado y
//   completo para el cierre (`faltantesDelExpediente(…, "cierre")`: el informe conjunto final con el operador, la
//   constancia de escribano del cruce irregular).
import { CARGOS, esCargo } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil, fechaCivilAR } from "@crm/plazos";

export type OrigenDeMedida = "investigacion" | "cnrt" | "jst" | "otra_autoridad";
export type EstadoDeMedida = "pendiente" | "cumplida" | "verificada";

/** Técnico 8.2.1 y contrato 7.6.3.1: de dónde sale la medida. */
export const ORIGENES_DE_MEDIDA: Record<OrigenDeMedida, string> = {
  investigacion: "Investigación propia",
  cnrt: "CNRT",
  jst: "Junta de Seguridad en el Transporte",
  otra_autoridad: "Otra autoridad",
};

type Error = { campo: string; mensaje: string };

const lleno = (valor: string | null | undefined): valor is string => typeof valor === "string" && valor.trim() !== "";

function siHayErrores(errores: Error[], codigo: string, titulo: string): void {
  if (errores.length) throw new ErrorDeDominio({ codigo, titulo, errores });
}

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

/**
 * REQ-SUC-009 (técnico 8.3.4; contrato 7.6.4.3): el informe se firma con al menos una causa y con medidas correctivas
 * (cada una con responsable y fecha, que la base exige) o, si no hacen falta, con el fundamento de por qué. Las dos
 * cosas juntas se contradicen.
 */
export function validarFirmaDelInforme(informe: {
  causas: readonly string[];
  fundamentoSinMedidas: string | null;
  medidas: number;
}): void {
  const errores: Error[] = [];
  if (!informe.causas.some(lleno)) {
    errores.push({ campo: "causas", mensaje: "El informe nombra al menos una causa del suceso" });
  }
  if (informe.medidas === 0 && !lleno(informe.fundamentoSinMedidas)) {
    errores.push({
      campo: "medidas",
      mensaje:
        "Registrá al menos una medida correctiva con responsable y fecha, o el fundamento de por qué no hacen falta",
    });
  }
  if (informe.medidas > 0 && lleno(informe.fundamentoSinMedidas)) {
    errores.push({
      campo: "fundamentoSinMedidas",
      mensaje: "El informe tiene medidas correctivas: el fundamento de que no hacen falta no corresponde",
    });
  }
  siHayErrores(errores, "informe-incompleto", "El informe de investigación no se puede firmar");
}

export type NuevaMedida = {
  origen: OrigenDeMedida;
  autoridad: string | null;
  descripcion: string;
  /** El cargo o área responsable, no el nombre de una persona. */
  responsable: string;
  /** `AAAA-MM-DD`: el plazo que fijó la autoridad o, si no lo fijó, uno razonable que carga quien la registra. */
  vence: string;
};

/**
 * REQ-SUC-013 (técnico 8.2.1; contrato 7.6.3.1): la medida tiene origen, descripción, responsable y vencimiento. La de
 * «otra autoridad» la nombra; las demás no llevan autoridad (la dice el origen). El vencimiento no es anterior al día
 * del suceso.
 */
export function validarNuevaMedida(medida: NuevaMedida, contexto: { horaSuceso: Date }): NuevaMedida {
  const errores: Error[] = [];
  if (!lleno(medida.descripcion)) errores.push({ campo: "descripcion", mensaje: "Describí la medida" });
  if (!lleno(medida.responsable)) {
    errores.push({ campo: "responsable", mensaje: "Nombrá el cargo o área responsable de la medida" });
  }
  const otra = medida.origen === "otra_autoridad";
  if (otra && !lleno(medida.autoridad)) {
    errores.push({ campo: "autoridad", mensaje: "Nombrá la autoridad que pidió la medida" });
  }
  if (!esFechaCivil(medida.vence)) {
    errores.push({ campo: "vence", mensaje: "No es una fecha válida (AAAA-MM-DD)" });
  } else if (medida.vence < fechaCivilAR(contexto.horaSuceso)) {
    errores.push({ campo: "vence", mensaje: "El vencimiento no puede ser anterior al día del suceso" });
  }
  siHayErrores(errores, "validacion", "La medida no es válida");
  return {
    origen: medida.origen,
    autoridad: otra ? (medida.autoridad as string).trim() : null,
    descripcion: medida.descripcion.trim(),
    responsable: medida.responsable.trim(),
    vence: medida.vence,
  };
}

function validarHora(campo: string, hora: Date, desde: { hora: Date; nombre: string }, ahora: Date): Error[] {
  if (Number.isNaN(hora.getTime())) return [{ campo, mensaje: "No es un instante válido" }];
  if (hora.getTime() > ahora.getTime()) return [{ campo, mensaje: "No puede ser a futuro" }];
  if (hora.getTime() < desde.hora.getTime()) return [{ campo, mensaje: `No puede ser anterior ${desde.nombre}` }];
  return [];
}

/**
 * REQ-SUC-013 (técnico 8.3.5; contrato 7.6.4.4): una medida pendiente pasa a «cumplida» solo con evidencia documental
 * adjunta (en `evidencias_del_suceso`, con su huella). La hora de cumplimiento no es a futuro ni anterior al suceso.
 */
export function validarCumplimiento(entrada: {
  estado: EstadoDeMedida;
  evidencias: number;
  cumplidaEn: Date;
  horaSuceso: Date;
  ahora: Date;
}): Date {
  if (entrada.estado !== "pendiente") {
    throw conflicto("La medida ya está cumplida", `Está ${entrada.estado}: el cumplimiento se registra una sola vez`);
  }
  if (entrada.evidencias === 0) {
    throw new ErrorDeDominio({
      codigo: "medida-sin-evidencia",
      titulo: "La medida no pasa a cumplida sin evidencia",
      errores: [{ campo: "evidencias", mensaje: "Adjuntá la evidencia documental de que se aplicó (técnico 8.3.5)" }],
    });
  }
  siHayErrores(
    validarHora("cumplidaEn", entrada.cumplidaEn, { hora: entrada.horaSuceso, nombre: "al suceso" }, entrada.ahora),
    "validacion",
    "El cumplimiento no es válido",
  );
  return entrada.cumplidaEn;
}

/**
 * REQ-SUC-013 (técnico 8.3.5; contrato 7.6.4.4): una medida cumplida pasa a «verificada» solo con la evaluación de su
 * eficacia. Una medida que no resultó eficaz no se verifica: se registra otra.
 */
export function validarVerificacion(entrada: {
  estado: EstadoDeMedida;
  cumplidaEn: Date | null;
  evaluacionDeEficacia: string;
  verificadaEn: Date;
  ahora: Date;
}): { verificadaEn: Date; evaluacionDeEficacia: string } {
  if (entrada.estado !== "cumplida" || !entrada.cumplidaEn) {
    throw conflicto(
      entrada.estado === "verificada" ? "La medida ya está verificada" : "La medida todavía no está cumplida",
      entrada.estado === "verificada"
        ? "La verificación se registra una sola vez"
        : "Registrá su cumplimiento con evidencia antes de evaluar su eficacia",
    );
  }
  const errores: Error[] = [];
  if (!lleno(entrada.evaluacionDeEficacia)) {
    errores.push({
      campo: "evaluacionDeEficacia",
      mensaje: "Evaluá si la medida fue eficaz y con qué evidencia (técnico 8.3.5)",
    });
  }
  errores.push(
    ...validarHora(
      "verificadaEn",
      entrada.verificadaEn,
      { hora: entrada.cumplidaEn, nombre: "al cumplimiento" },
      entrada.ahora,
    ),
  );
  siHayErrores(errores, "validacion", "La verificación no es válida");
  return { verificadaEn: entrada.verificadaEn, evaluacionDeEficacia: entrada.evaluacionDeEficacia.trim() };
}

const NOMBRES_DE_CARGOS: ReadonlySet<string> = new Set(Object.values(CARGOS).map((c) => c.nombre));

/**
 * REQ-SUC-013; Ley 25.326 (datos personales): el responsable de una medida es texto libre («el cargo o área, no una
 * persona», pero nada impide escribir un nombre). En los eventos (`sucesos.medida-registrada` y
 * `sucesos.alerta-de-medida`; desde T1-456, también el responsable de una versión del plan de respuesta y el instructor de
 * una capacitación) sale solo si es un cargo del catálogo de `@crm/identidad` (ADR 0013), por su código
 * (`jefe_via_y_obras`) o por su nombre exacto («Jefe de Vía y Obras»); si no, el evento no lo lleva. Un área no tiene
 * catálogo todavía: no sale.
 */
export function responsableParaEventos(responsable: string): string | undefined {
  const valor = responsable.trim();
  return esCargo(valor) || NOMBRES_DE_CARGOS.has(valor) ? valor : undefined;
}

/** REQ-SUC-013: una medida sin cumplir vence al terminar el día de su vencimiento (hora argentina). */
export const medidaVencida = (medida: { estado: EstadoDeMedida; vence: string }, hoy: string) =>
  medida.estado === "pendiente" && medida.vence < hoy;

export type EstadoParaElCierre = "registrado" | "informado" | "normalizado" | "en_investigacion" | "cerrado";

/**
 * REQ-SUC-009 y técnico 8.3: el suceso se cierra una sola vez, ya normalizado, con el informe de investigación firmado
 * y el expediente presentado y completo para el cierre. Lanza 409 por el estado y 422 con todo lo que falta junto.
 */
export function validarCierre(entrada: {
  estado: EstadoParaElCierre;
  informe: { firmado: boolean } | null;
  expediente: { presentado: boolean; faltantes: readonly { tipo: string; detalle: string }[] } | null;
}): void {
  if (entrada.estado === "cerrado") throw conflicto("El suceso ya está cerrado", "Se cierra una sola vez");
  if (entrada.estado !== "normalizado" && entrada.estado !== "en_investigacion") {
    throw conflicto(
      "Solo se cierra un suceso normalizado",
      "Normalizá la circulación (contrato 7.6.4.1) antes de cerrar el suceso",
    );
  }
  const errores: Error[] = [];
  if (!entrada.informe?.firmado) {
    errores.push({
      campo: "investigacion",
      mensaje: entrada.informe
        ? "El informe de investigación no está firmado"
        : "Falta el informe de investigación con causas y medidas (técnico 8.3.4)",
    });
  }
  if (!entrada.expediente?.presentado) {
    errores.push({
      campo: "expediente",
      mensaje: entrada.expediente
        ? "El expediente no se presentó a Seguridad Operacional"
        : "El suceso no tiene expediente",
    });
  }
  for (const f of entrada.expediente?.faltantes ?? []) errores.push({ campo: f.tipo, mensaje: f.detalle });
  siHayErrores(errores, "suceso-no-se-cierra", "El suceso no se puede cerrar");
}
