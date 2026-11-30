// Contactos de emergencia y recursos de auxilio por ubicación (REQ-SUC-023). Técnico 8.1.7 inc. 4 y 5: coordinar con
// las autoridades y tener disponibles equipos de auxilio, comunicaciones, brigadas y material de señalamiento;
// SO-001 IV.3.3: la Guardia Pasiva Legal 24 h; SO-PE-001 V.1.1.1 y V.1.3: el centro de control avisa a emergencias de
// la jurisdicción. Dado un ramal y un km, la jurisdicción la da red ferroviaria (ADR 0009 §2) y acá se eligen los
// contactos que le corresponden y los recursos del ramal, con los fuera de servicio aparte.
import { ErrorDeDominio } from "@crm/nucleo";

export const TIPOS_DE_CONTACTO = {
  policia: "Policía",
  bomberos: "Bomberos",
  emergencias_medicas: "Emergencias médicas",
  defensa_civil: "Defensa Civil",
  centro_de_control: "Centro de control",
  guardia_legal: "Guardia Pasiva Legal",
} as const;

export type TipoDeContacto = keyof typeof TIPOS_DE_CONTACTO;

/** Los del ramal, sin jurisdicción: el centro de control y la guardia legal (SO-001 IV.3.3). */
export const CONTACTOS_DEL_RAMAL: readonly TipoDeContacto[] = ["centro_de_control", "guardia_legal"];

export const TIPOS_DE_RECURSO = {
  grua: "Grúa",
  equipo_de_rescate: "Equipo de rescate",
  brigada: "Brigada",
  comunicaciones: "Equipo de comunicaciones",
  senalamiento: "Material de señalamiento",
  vehiculo: "Vehículo",
  otro: "Otro",
} as const;

export type TipoDeRecurso = keyof typeof TIPOS_DE_RECURSO;

export const ESTADOS_DE_RECURSO = {
  disponible: "Disponible",
  en_uso: "En uso",
  fuera_de_servicio: "Fuera de servicio",
} as const;

export type EstadoDeRecurso = keyof typeof ESTADOS_DE_RECURSO;

/** La jurisdicción de un contacto de emergencias: la provincia y, si es de uno solo, el departamento y el municipio. */
export type JurisdiccionDelContacto = {
  provincia: string | null;
  departamento: string | null;
  municipio: string | null;
};

export type ContactoDeEmergencia = JurisdiccionDelContacto & {
  id: string;
  tipo: TipoDeContacto;
  activo: boolean;
};

export type RecursoDeAuxilio = { id: string; estado: EstadoDeRecurso; baseKm: number };

/** La jurisdicción del km, como la responde red ferroviaria (REQ-RED-020). */
export type JurisdiccionDelKm = { provincia: string; departamento: string | null; municipio: string | null };

const igual = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.trim().toLocaleLowerCase("es") === b.trim().toLocaleLowerCase("es");

/**
 * Qué tan específico es un contacto para la jurisdicción del km: 3 si es del municipio, 2 del departamento, 1 de la
 * provincia; null si no le corresponde (otra provincia, u otro departamento o municipio que el del km).
 */
export function cercaniaDeJurisdiccion(c: JurisdiccionDelContacto, j: JurisdiccionDelKm): number | null {
  if (c.provincia !== j.provincia) return null;
  if (c.departamento !== null && !igual(c.departamento, j.departamento)) return null;
  if (c.municipio !== null && !igual(c.municipio, j.municipio)) return null;
  return 1 + (c.departamento !== null ? 1 : 0) + (c.municipio !== null ? 1 : 0);
}

/**
 * Los contactos activos para la ubicación: los de emergencias de su jurisdicción, del más específico al más general
 * (municipio, departamento, provincia), y los del ramal (centro de control y guardia legal). Sin jurisdicción cargada
 * en red ferroviaria no se ofrece ningún contacto de emergencias: se avisa por el centro de control.
 */
export function contactosParaLaUbicacion<C extends ContactoDeEmergencia>(
  contactos: readonly C[],
  jurisdiccion: JurisdiccionDelKm | null,
): { emergencias: C[]; centroDeControl: C[]; guardiaLegal: C[] } {
  const activos = contactos.filter((c) => c.activo);
  const emergencias = jurisdiccion
    ? activos
        .filter((c) => !CONTACTOS_DEL_RAMAL.includes(c.tipo))
        .map((c) => ({ c, cercania: cercaniaDeJurisdiccion(c, jurisdiccion) }))
        .filter((x): x is { c: C; cercania: number } => x.cercania !== null)
        .sort((a, b) => b.cercania - a.cercania || a.c.tipo.localeCompare(b.c.tipo) || a.c.id.localeCompare(b.c.id))
        .map((x) => x.c)
    : [];
  return {
    emergencias,
    centroDeControl: activos.filter((c) => c.tipo === "centro_de_control"),
    guardiaLegal: activos.filter((c) => c.tipo === "guardia_legal"),
  };
}

/**
 * Los recursos del ramal para un km, del más cercano al más lejano por su base. Técnico 8.1.7 inc. 5: solo se ofrece
 * como disponible lo que está disponible; lo que está en uso o fuera de servicio va aparte, con su estado.
 */
export function recursosParaElKm<R extends RecursoDeAuxilio>(
  recursos: readonly R[],
  km: number,
): { disponibles: (R & { distanciaKm: number })[]; noDisponibles: (R & { distanciaKm: number })[] } {
  const conDistancia = recursos
    .map((r) => ({ ...r, distanciaKm: Math.round(Math.abs(r.baseKm - km) * 1000) / 1000 }))
    .sort((a, b) => a.distanciaKm - b.distanciaKm || a.id.localeCompare(b.id));
  return {
    disponibles: conDistancia.filter((r) => r.estado === "disponible"),
    noDisponibles: conDistancia.filter((r) => r.estado !== "disponible"),
  };
}

/** Un contacto de emergencias necesita su provincia; el centro de control y la guardia legal no llevan jurisdicción. */
export function validarJurisdiccionDelContacto(tipo: TipoDeContacto, j: JurisdiccionDelContacto): void {
  const delRamal = CONTACTOS_DEL_RAMAL.includes(tipo);
  const errores: { campo: string; mensaje: string }[] = [];
  if (!delRamal && !j.provincia) {
    errores.push({ campo: "provincia", mensaje: "Un contacto de emergencias es de una provincia" });
  }
  if (!delRamal && !j.departamento && j.municipio) {
    errores.push({ campo: "departamento", mensaje: "Un contacto de un municipio dice también su departamento" });
  }
  if (delRamal && (j.provincia || j.departamento || j.municipio)) {
    errores.push({
      campo: "provincia",
      mensaje: "El centro de control y la guardia legal son del ramal, sin jurisdicción",
    });
  }
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "jurisdiccion-del-contacto",
      titulo: "La jurisdicción del contacto no corresponde a su tipo",
      errores,
    });
  }
}
