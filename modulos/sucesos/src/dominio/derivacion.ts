// Derivación de los avisos de un suceso (REQ-SUC-003, REQ-SUC-026 y REQ-SUC-028), migrada de la demo
// (domain/reglas.ts). Sale del tipo, la gravedad, la jurisdicción del ramal y km y de si hay terceros, heridos,
// personal herido, pérdida de carga, operador, un arrollamiento con conductor identificado o un tren de pasajeros.
// Fuentes: contrato 7.6.1.1 y 7.6.1.2; técnico 8.1.7 inc. 1, 2 y 4; SO-PE-001 V.1.2, V.1.3, V.1.3.9, V.2.3, V.2.4 y
// V.3.3; SO-001 IV.3.3 y IV.4.3. Es la lista de lo que corresponde avisar: el envío con hora, canal y constancia lo
// registra la capa de aplicación.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  subtipo as buscarSubtipo,
  type Categoria,
  type Clase,
  type Gravedad,
  heridos,
  type Victimas,
} from "./catalogos.ts";

export type Ambito = "interno" | "emergencias" | "autoridad" | "operador" | "seguro";

export const DESTINOS = {
  jefe_up: { nombre: "Jefe de Unidad de Producción", ambito: "interno" },
  seguridad_operacional: { nombre: "Seguridad Operacional", ambito: "interno" },
  via_obras: { nombre: "Vía y Obras", ambito: "interno" },
  mecanica: { nombre: "Mecánica", ambito: "interno" },
  transporte: { nombre: "Transporte", ambito: "interno" },
  subgerente_produccion: { nombre: "Subgerente de Producción", ambito: "interno" },
  gpl: { nombre: "Guardia Pasiva Legal", ambito: "interno" },
  comercial: { nombre: "Comercial · reclamos por faltantes", ambito: "interno" },
  rrhh_art: { nombre: "RR. HH. · ART", ambito: "interno" },
  seguros: { nombre: "Jefatura de Seguros", ambito: "seguro" },
  art: { nombre: "ART · denuncia del arrollamiento", ambito: "seguro" },
  policia: { nombre: "Policía", ambito: "emergencias" },
  bomberos: { nombre: "Bomberos", ambito: "emergencias" },
  emergencias_medicas: { nombre: "Emergencias médicas", ambito: "emergencias" },
  defensa_civil: { nombre: "Defensa Civil", ambito: "emergencias" },
  operador: { nombre: "Operador del tren", ambito: "operador" },
  operadores_ramal: { nombre: "Operadores del ramal", ambito: "operador" },
  operador_pasajeros: { nombre: "Operador de pasajeros del convenio", ambito: "operador" },
  cnrt: { nombre: "CNRT · Autoridad de Contralor", ambito: "autoridad" },
  registro_arrollamientos_cnrt: { nombre: "Registro de arrollamientos de la CNRT", ambito: "autoridad" },
  concedente: { nombre: "Concedente · Ministerio de Economía", ambito: "autoridad" },
  autoridad_regulatoria: { nombre: "Autoridad Regulatoria · Secretaría de Transporte", ambito: "autoridad" },
} as const satisfies Record<string, { nombre: string; ambito: Ambito }>;

export type Destino = keyof typeof DESTINOS;

export const AMBITOS: Record<Ambito, string> = {
  interno: "Áreas internas",
  emergencias: "Emergencias y autoridades locales",
  autoridad: "Autoridades de la concesión",
  operador: "Operadores ferroviarios",
  seguro: "Seguros y ART",
};

export type TipoDeAviso =
  | "derivacion"
  | "interrupcion"
  | "hecho_relevante"
  | "seguro"
  | "arrollamiento"
  | "informe_pasajeros";

export type ItemDeAviso = {
  tipo: TipoDeAviso;
  destino: Destino;
  motivo: string;
  norma: string;
  /** Sugerido (false) cuando corresponde según lo que se encuentre en el lugar. */
  obligatorio: boolean;
  /** Jurisdicción territorial del ramal y km, para los avisos a emergencias y autoridades locales. */
  jurisdiccion: string | null;
};

/** Jurisdicción del punto de la red (la da red ferroviaria por su puerto de consulta, ADR 0009). */
export type Jurisdiccion = { provincia: string; departamento?: string | null; municipio?: string | null };

/** Tren de pasajeros involucrado, con el convenio que lo vincula (REQ-SUC-028). */
export type TrenDePasajeros = { convenio: string; operador: string };

export type ContextoDeDerivacion = {
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  ubicacion: { ramal: string; km: number };
  jurisdiccion: Jurisdiccion | null;
  conTerceros: boolean;
  victimas: Victimas;
  personalHerido: boolean;
  perdidaCarga: boolean;
  interrumpe: boolean;
  operador: { id: string } | null;
  conductorIdentificado: boolean;
  trenDePasajeros: TrenDePasajeros | null;
  hechoRelevante: boolean;
};

export const NORMA_ARROLLAMIENTOS = "CCT LF art. 34; CCT UF art. 13 d); Res. SRT 558/2009 y 65/2011";

const formatoKm = (km: number) => km.toFixed(3).replace(".", ",");

function nombreDeJurisdiccion(c: ContextoDeDerivacion): string {
  const j = c.jurisdiccion;
  const nombre = j ? [j.municipio, j.departamento, j.provincia].filter((p): p is string => !!p?.trim()).join(", ") : "";
  return nombre || `Jurisdicción sin determinar (ramal ${c.ubicacion.ramal}, km ${formatoKm(c.ubicacion.km)})`;
}

/**
 * Colisión con una persona (arrollamiento, del lado del conductor): circuito de la CNRT y la ART del CCT LF art. 34.
 * «Interpretación: validar con el asesor» (REQ-SUC-026).
 */
export function esArrollamiento(categoria: string, subtipo: string | null): boolean {
  return Boolean(buscarSubtipo(categoria, subtipo)?.conPersona);
}

/** REQ-SUC-026: un arrollamiento con conductor identificado abre su seguimiento (lo lleva el módulo de personal). */
export function abreSeguimientoDelConductor(c: ContextoDeDerivacion): boolean {
  return c.conductorIdentificado && esArrollamiento(c.categoria, c.subtipo);
}

/** REQ-SUC-028: un tren de pasajeros queda vinculado a su convenio y a su operador. */
export function validarTrenDePasajeros(tren: TrenDePasajeros | null): void {
  if (!tren) return;
  const errores = [
    ...(tren.convenio?.trim() ? [] : [{ campo: "trenDePasajeros.convenio", mensaje: "Falta el convenio" }]),
    ...(tren.operador?.trim() ? [] : [{ campo: "trenDePasajeros.operador", mensaje: "Falta el operador" }]),
  ];
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "tren-de-pasajeros-sin-convenio",
      titulo: "El tren de pasajeros no tiene su convenio",
      errores,
    });
  }
}

export function derivaciones(c: ContextoDeDerivacion): ItemDeAviso[] {
  const salida: ItemDeAviso[] = [];
  const jurisdiccion = nombreDeJurisdiccion(c);
  const agregar = (tipo: TipoDeAviso, destino: Destino, motivo: string, norma: string, obligatorio = true) =>
    salida.push({
      tipo,
      destino,
      motivo,
      norma,
      obligatorio,
      jurisdiccion: DESTINOS[destino].ambito === "emergencias" ? jurisdiccion : null,
    });

  const accidente = c.clase === "accidente";
  const terceros = c.conTerceros || Boolean(buscarSubtipo(c.categoria, c.subtipo)?.conTerceros);
  const lesionados = c.victimas.fatales > 0 || heridos(c.victimas) > 0;
  const colisionConTerceros = c.categoria === "colision" && terceros;
  const incendio = c.categoria === "incendio_derrame";

  agregar(
    "derivacion",
    "jefe_up",
    "Despliega recursos, evalúa la vía y el material, avisa a policía y emergencias",
    "SO-PE-001 V.1.2 y V.1.3",
  );
  agregar("derivacion", "seguridad_operacional", "Registra y sigue el suceso; parte diario a la CNRT", "SO-001 IV.3.2");

  if (accidente) {
    // SO-PE-001 V.1.2: el centro de control avisa a los servicios de la jurisdicción.
    agregar("derivacion", "via_obras", "Evaluación y normalización de la vía", "SO-PE-001 V.1.2; SO-001 IV.4.1");
    agregar("derivacion", "mecanica", "Evaluación del material rodante", "SO-PE-001 V.1.2; SO-001 IV.4.1");
    agregar("derivacion", "transporte", "Reordenamiento de la circulación", "SO-PE-001 V.1.2; SO-001 IV.4.1");
    agregar(
      "derivacion",
      "subgerente_produccion",
      "Monitoreo y estado de situación a la Gerencia de Línea",
      "SO-001 IV.4.8",
    );
  }

  if (accidente || terceros) {
    agregar("derivacion", "policia", "Denuncia policial: en todos los casos, aun sin daños", "SO-PE-001 V.2.1 y V.3.3");
  }
  if (terceros) {
    agregar(
      "derivacion",
      "gpl",
      "Guardia Pasiva Legal 24×365: decide la intervención de un abogado",
      "SO-001 IV.3.3 y IV.4.3",
    );
  }
  if (lesionados || colisionConTerceros) {
    agregar(
      "derivacion",
      "emergencias_medicas",
      "Atención de lesionados. No mover a los lesionados",
      "SO-PE-001 V.1.3 y V.3.3",
      lesionados,
    );
  }
  if (incendio || colisionConTerceros) {
    agregar("derivacion", "bomberos", "Incendio, derrame o rescate", "Técnico 8.1.7 inc. 4", incendio);
  }
  if (incendio || c.gravedad === "accidente_grave") {
    agregar("derivacion", "defensa_civil", "Coordinación con autoridades competentes", "Técnico 8.1.7 inc. 4");
  }
  if (c.perdidaCarga) {
    agregar("derivacion", "comercial", "Pérdida de mercadería: reclamo y aviso al seguro", "SO-PE-001 V.1.3.9");
  }
  if (c.personalHerido) {
    agregar("derivacion", "rrhh_art", "Personal herido: intervención de la ART", "SO-PE-001 V.2.3; SO-001 IV.4.3");
  }
  if (c.operador) {
    agregar("derivacion", "operador", "Operador del tren involucrado: acta conjunta", "SO-001 IV.4.5; técnico 8.3.6");
  }

  if (c.interrumpe) {
    agregar("interrupcion", "cnrt", "Aviso de interrupción", "Contrato 7.3.9");
    agregar("interrupcion", "operadores_ramal", "Aviso de interrupción a los operadores", "Contrato 7.3.9");
  }

  if (accidente) {
    agregar("seguro", "seguros", "Denuncia del siniestro a la aseguradora", "SO-PE-001; SO-001 IV.4.6");
  }

  if (abreSeguimientoDelConductor(c)) {
    agregar(
      "arrollamiento",
      "registro_arrollamientos_cnrt",
      "Comunicación del arrollamiento al registro habilitado por la CNRT",
      NORMA_ARROLLAMIENTOS,
    );
    agregar(
      "arrollamiento",
      "art",
      "Denuncia inmediata del arrollamiento a la ART del conductor",
      NORMA_ARROLLAMIENTOS,
    );
  }

  if (c.trenDePasajeros) {
    const { convenio, operador } = c.trenDePasajeros;
    // Acuerdo marco con SOFSE (2014), arts. 7 y 8: informar a la Autoridad de Control y dar copia al operador.
    agregar(
      "informe_pasajeros",
      "cnrt",
      `Informe del suceso con tren de pasajeros (convenio ${convenio})`,
      "Acuerdo marco con SOFSE 2014, arts. 7 y 8",
    );
    agregar(
      "informe_pasajeros",
      "operador_pasajeros",
      `Copia del informe a ${operador} (convenio ${convenio})`,
      "Acuerdo marco con SOFSE 2014, arts. 7 y 8",
    );
  }

  if (c.hechoRelevante) salida.push(...derivacionesDeHechoRelevante());
  return salida;
}

/** Contrato 24.3.1 y 4.1.1 inc. 20: el hecho relevante se informa al concedente, a la CNRT y a la autoridad. */
export function derivacionesDeHechoRelevante(): ItemDeAviso[] {
  return [
    { destino: "concedente" as const, norma: "Contrato 24.3.1" },
    { destino: "cnrt" as const, norma: "Contrato 24.3.1" },
    { destino: "autoridad_regulatoria" as const, norma: "Contrato 4.1.1 inc. 20" },
  ].map(({ destino, norma }) => ({
    tipo: "hecho_relevante",
    destino,
    motivo: "Hecho relevante",
    norma,
    obligatorio: true,
    jurisdiccion: null,
  }));
}
