// Modelo de la pantalla del detalle del suceso (T1-37): los tipos de lo que devuelven las rutas que lee, el nombre y la
// norma de cada reloj, el orden en que se muestran y las filas de datos. Lógica pura y sin dependencias de Node: corre
// en el navegador. Los nombres de los relojes, los canales y los tipos de contacto repiten los del dominio
// (`dominio/relojes.ts`, `dominio/avisos.ts`, `dominio/emergencias.ts`), que no se pueden importar acá porque arrastran
// `@crm/nucleo`; `detalle.test.ts` verifica que coincidan.
import { type EstadoPlazo, estadoDePlazo, LINEAS, type TonoInsignia } from "@crm/ui";
import { categoria as categoriaDe, gravedad as gravedadDe, nombreDeTipologia } from "../dominio/catalogos.ts";
import { DATOS_MINIMOS, type DatoMinimoId } from "../dominio/onceDatos.ts";
import type { Investigacion } from "../dominio/situacionDeInvestigacion.ts";
import { formatearKm, horaLegible, horaLocalOficial } from "./modelo.ts";

// --- Lo que devuelven las rutas ---------------------------------------------------------------------------------

/** Un reloj como lo guarda `relojes_del_suceso` (`GET /api/sucesos/:id`). */
export type RelojDelDetalle = {
  clave: string;
  tipo: string;
  inicio: string;
  vence: string;
  cumplidoEn: string | null;
  descartadoEn: string | null;
  /**
   * T1-172 (contrato 24.3.1): la hora declarada de un envío retroactivo del hecho relevante, a validar por otro usuario.
   * Con ella el reloj está «a validar», ni cumplido ni vencido, aunque traiga `cumplidoEn` (la hora del registro).
   * Opcional: una API anterior no la manda.
   */
  aValidarEn?: string | null;
};

/** El suceso con sus relojes (`GET /api/sucesos/:id`). Nunca trae el conductor ni el jefe de tren (Ley 25.326). */
export type SucesoDelDetalle = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  fueraDeLaConcesion: boolean;
  estado: string;
  /** Aparte del estado (T1-384). Opcional: una API anterior no la manda, y entonces se dice que no hay dato. */
  investigacion?: Investigacion;
  clase: string;
  categoria: string;
  subtipo: string | null;
  gravedad: string;
  horaSuceso: string;
  horaConocimiento: string;
  conTerceros: boolean;
  victimas: { fatales: number; heridosGraves: number; heridosLeves: number };
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  marcas: { incendio: boolean; derrame: boolean; danoAmbiental: boolean };
  tren: string | null;
  locomotora: string | null;
  origen: string | null;
  destino: string | null;
  magnitud: { vagones: { numero: string; posicion: number | null; estado: string }[]; detalle: string } | null;
  danosViaM: number | null;
  clima: string | null;
  accesoVehicular: boolean | null;
  otrosDatos: string | null;
  noAplica: { dato: string; fundamento: string }[];
  datosFaltantes: string[];
  motivosDeHechoRelevante: string[];
  inicioTrabajos: string | null;
  normalizadoEn: string | null;
  version: number;
  relojes: RelojDelDetalle[];
};

export type Contacto = { id: string; tipo: string; nombre: string; telefono: string; canalAlternativo: string | null };

/** La derivación de avisos del suceso (`GET /api/sucesos/:id/avisos`, REQ-SUC-003). */
export type DerivacionDelSuceso = {
  sucesoId: string;
  avisos: {
    tipo: string;
    destino: string;
    nombre: string;
    ambito: string;
    motivo: string;
    norma: string;
    obligatorio: boolean;
    exigeValidacion: boolean;
    registrable: boolean;
    enviados: string[];
    contactos: Contacto[];
  }[];
  enviados: { id: string; destino: string; destinatario: string; canal: string; enviadoEn: string }[];
};

/** La normalización del suceso (`GET /api/sucesos/:id/normalizacion`, T1-28); 404 mientras no se normalizó. */
export type NormalizacionDelSuceso = {
  normalizadoEn: string;
  interrupcion: { desde: string; hasta: string; minutos: number } | null;
  danosEnLaVia: boolean;
  boletinDePrecaucion: string | null;
  fundamentoSinPrecaucion: string | null;
};

/** El convenio de pasajeros del suceso (`GET /api/sucesos/:id/convenio-de-pasajeros`, T1-32); 404 si no tiene. */
export type ConvenioDelSuceso = {
  convenio: { id: string; nombre: string; operador: string; norma: string };
  tren: string;
  demandas: {
    id: string;
    tipo: string;
    referencia: string;
    recibidaEn: string;
    vence: string;
    estado: string;
    aviso: { enviadoEn: string; medio: string; enPlazo: boolean } | null;
  }[];
};

/** Cuántos testigos, víctimas y personas con lesiones hay (`GET /api/sucesos/:id/personas/cantidad`, T1-29). */
export type CantidadDePersonas = { testigos: number; victimas: number; lesiones: number };

/** Cuántos pedidos de informe y descargos hay (`GET /api/sucesos/:id/pedidos-de-informe/cantidad`, T1-25). */
export type CantidadDePedidos = { pedidos: number; descargos: number };

// --- Relojes ------------------------------------------------------------------------------------------------------

/** Nombre y norma de cada reloj: los mismos que les pone `relojesDelSuceso` (DESIGN.md: ningún reloj sin su norma). */
export const RELOJES: Record<string, { nombre: string; norma: string }> = {
  restitucion: { nombre: "Iniciar la restitución", norma: "Técnico 8.3.1; contrato 7.6.4.5" },
  restablecimiento: { nombre: "Restablecer la circulación", norma: "Contrato 7.6.4.1; técnico 24.3.3" },
  hecho_relevante: { nombre: "Informar el hecho relevante", norma: "Contrato 24.3.1 y 4.1.1 inc. 20" },
  expediente: {
    nombre: "Presentar el expediente",
    norma: "Técnico 8.3.2 y 8.3.3; contrato 7.6.4.2; SO-PE-001 V.1.6 a V.1.11",
  },
  pedido_de_informe: {
    nombre: "Descargo del agente",
    norma: "SO-PE-001 V.1.11 y V.3.4 a V.3.7; formularios SO-PE-001/06 y /07",
  },
  demanda: {
    nombre: "Avisar la demanda al operador de pasajeros",
    norma: "Convenios con el operador de pasajeros (anexo 4 de los PBCP)",
  },
  aseguradora: { nombre: "Denunciar el siniestro a la aseguradora", norma: "SO-PE-001 V.6; SO-001 IV.4.6" },
  fuerza_mayor_notificacion: { nombre: "Notificar la fuerza mayor", norma: "Contrato 26.2; anexo IV 6" },
  fuerza_mayor_informe: { nombre: "Presentar el informe de fuerza mayor", norma: "Contrato 26.3; anexo IV 6" },
};

/** Nombre y norma de un tipo de reloj; uno que la pantalla no conoce se muestra con su clave. */
export const textoDeReloj = (tipo: string) => RELOJES[tipo] ?? { nombre: tipo, norma: "Norma sin catalogar" };

/** El estado de @crm/ui más el «a validar» del hecho relevante (T1-172; contrato 24.3.1), que no corre con la hora. */
export type EstadoDelRelojDelDetalle = EstadoPlazo | "a-validar";

export type RelojOrdenado = RelojDelDetalle & { nombre: string; norma: string; estado: EstadoDelRelojDelDetalle };

/** Lo más comprometido primero (DESIGN.md): vencido, por vencer, corriendo, cumplido tarde, a validar y cumplido. */
const PRIORIDAD: Record<EstadoDelRelojDelDetalle, number> = {
  vencido: 0,
  "por-vencer": 1,
  corriendo: 2,
  "cumplido-tarde": 3,
  "a-validar": 4,
  cumplido: 5,
};

/** Los relojes vigentes en orden de urgencia (a igual estado, el que vence antes) y los descartados aparte. */
export function ordenarRelojes(
  relojes: readonly RelojDelDetalle[],
  ahora: Date,
): { vigentes: RelojOrdenado[]; descartados: RelojOrdenado[] } {
  const conEstado = relojes.map((r) => ({
    ...r,
    ...textoDeReloj(r.tipo),
    // Contrato 24.3.1: la hora declarada sin validar no es cumplido ni vencido (T1-172), aunque traiga `cumplidoEn`.
    estado: r.aValidarEn
      ? ("a-validar" as const)
      : estadoDePlazo(
          {
            inicio: new Date(r.inicio),
            vence: new Date(r.vence),
            cumplido: r.cumplidoEn ? new Date(r.cumplidoEn) : null,
          },
          ahora,
        ).estado,
  }));
  const vigentes = conEstado
    .filter((r) => !r.descartadoEn)
    .sort((a, b) => PRIORIDAD[a.estado] - PRIORIDAD[b.estado] || Date.parse(a.vence) - Date.parse(b.vence));
  return { vigentes, descartados: conEstado.filter((r) => r.descartadoEn) };
}

// --- Textos -------------------------------------------------------------------------------------------------------

/** «dd/mm/aaaa hh:mm» en la hora oficial; una raya si no hay hora. */
export const fechaHora = (iso: string | null | undefined) => (iso ? horaLegible(horaLocalOficial(new Date(iso))) : "—");

export const ESTADOS_DEL_SUCESO: Record<string, { texto: string; tono: TonoInsignia }> = {
  registrado: { texto: "Registrado", tono: "atencion" },
  informado: { texto: "Informado", tono: "info" },
  normalizado: { texto: "Normalizado", tono: "exito" },
  cerrado: { texto: "Cerrado", tono: "neutro" },
};

export const estadoDelSuceso = (estado: string) => ESTADOS_DEL_SUCESO[estado] ?? { texto: estado, tono: "neutro" };

/**
 * La investigación, aparte del estado del suceso (T1-384; contrato 7.6.4.1 a 7.6.4.3; técnico 8.3.6), siempre dicha en
 * palabras. Nombra la investigación porque el suceso ya muestra al lado su estado, y sus relojes también dicen «en curso».
 */
export const INVESTIGACION_DEL_SUCESO: Record<Investigacion, { texto: string; tono: TonoInsignia }> = {
  sin_abrir: { texto: "Investigación sin abrir", tono: "neutro" },
  en_curso: { texto: "Investigación en curso", tono: "info" },
  concluida: { texto: "Investigación concluida", tono: "exito" },
};

const SIN_INVESTIGACION: { texto: string; tono: TonoInsignia } = { texto: "Investigación sin datos", tono: "neutro" };

export const investigacionDelSuceso = (investigacion: Investigacion | undefined) =>
  (investigacion && INVESTIGACION_DEL_SUCESO[investigacion]) ?? SIN_INVESTIGACION;

/** Canales de un aviso enviado (`CANALES` de `dominio/avisos.ts`). */
export const CANALES = {
  telefono: "Teléfono",
  radio: "Radio",
  correo_electronico: "Correo electrónico",
  mensajeria: "Mensajería",
  presencial: "En persona",
  nota: "Nota",
} as const;

/** Tipos de contacto de emergencia (`TIPOS_DE_CONTACTO` de `dominio/emergencias.ts`). */
export const TIPOS_DE_CONTACTO = {
  policia: "Policía",
  bomberos: "Bomberos",
  emergencias_medicas: "Emergencias médicas",
  defensa_civil: "Defensa Civil",
  centro_de_control: "Centro de control",
  guardia_legal: "Guardia Pasiva Legal",
} as const;

const etiqueta = (catalogo: Record<string, string>, clave: string) => catalogo[clave] ?? clave;
export const canalDe = (canal: string) => etiqueta(CANALES, canal);
export const tipoDeContacto = (tipo: string) => etiqueta(TIPOS_DE_CONTACTO, tipo);

/** Estado del reloj de una demanda del convenio (REQ-SUC-029), dicho en palabras y con su tono. */
export const ESTADOS_DE_DEMANDA: Record<string, { texto: string; tono: TonoInsignia }> = {
  en_curso: { texto: "En curso", tono: "info" },
  por_vencer: { texto: "Por vencer", tono: "atencion" },
  vencido: { texto: "Vencido", tono: "alerta" },
  cumplido: { texto: "Avisada", tono: "exito" },
  cumplido_tarde: { texto: "Avisada tarde", tono: "alerta" },
};

export const estadoDeDemanda = (estado: string) => ESTADOS_DE_DEMANDA[estado] ?? { texto: estado, tono: "neutro" };

// --- Datos del suceso -----------------------------------------------------------------------------------------------

const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;

/** «Belgrano · ramal c3 · km 12,400»: la ubicación siempre por ramal y km. */
export const ubicacionDe = (s: Pick<SucesoDelDetalle, "linea" | "ramal" | "km">) =>
  `${nombreDeLinea(s.linea)} · ramal ${s.ramal} · km ${formatearKm(s.km)}`;

/** Clase, tipología y gravedad con los nombres del catálogo (técnico 2.1.1.1; SO-001 III.1 a III.3). */
export function clasificacionDe(s: Pick<SucesoDelDetalle, "clase" | "categoria" | "subtipo" | "gravedad">): string {
  const clase = s.clase === "accidente" ? "Accidente" : s.clase === "incidente" ? "Incidente" : s.clase;
  const tipologia = categoriaDe(s.categoria) ? nombreDeTipologia(s.categoria, s.subtipo) : s.categoria;
  return [clase, tipologia, gravedadDe(s.gravedad)?.nombre ?? s.gravedad].join(" · ");
}

const SIN_DATO = "Sin dato";
const siNo = (v: boolean | null) => (v === null ? SIN_DATO : v ? "Sí" : "No");
const texto = (v: string | null) => (v?.trim() ? v : SIN_DATO);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export type FilaDeDatos = { termino: string; valor: string; dato?: boolean };

/** Las filas del suceso: lugar y hora, y los once datos del aviso; un dato con «no aplica» muestra su fundamento. */
export function filasDelSuceso(s: SucesoDelDetalle): FilaDeDatos[] {
  const noAplica = new Map(s.noAplica.map((n) => [n.dato, n.fundamento]));
  const fila = (dato: DatoMinimoId, termino: string, valor: string, esDato = false): FilaDeDatos => {
    const fundamento = noAplica.get(dato);
    return fundamento ? { termino, valor: `No aplica: ${fundamento}` } : { termino, valor, dato: esDato };
  };
  const { fatales, heridosGraves, heridosLeves } = s.victimas;
  const tren = [s.tren, s.locomotora].filter((v) => v?.trim()).join(" · ");
  const recorrido = s.origen?.trim() && s.destino?.trim() ? `${s.origen} → ${s.destino}` : SIN_DATO;
  const magnitud = s.magnitud
    ? [s.magnitud.vagones.map((v) => v.numero).join(", "), s.magnitud.detalle].filter(Boolean).join(" · ")
    : "";
  return [
    { termino: "Hora del suceso", valor: fechaHora(s.horaSuceso), dato: true },
    { termino: "Hora de conocimiento", valor: fechaHora(s.horaConocimiento), dato: true },
    { termino: "Km", valor: formatearKm(s.km), dato: true },
    {
      termino: "Víctimas",
      valor: [
        plural(fatales, "fatal", "fatales"),
        plural(heridosGraves, "herido grave", "heridos graves"),
        plural(heridosLeves, "herido leve", "heridos leves"),
      ].join(" · "),
    },
    { termino: "Interrumpe la circulación", valor: s.interrumpe ? "Sí" : "No" },
    fila("tren", "Tren y locomotora", tren || SIN_DATO, Boolean(tren)),
    fila("origen_destino", "Origen y destino", recorrido),
    fila("via_principal", "Afecta la vía principal", siNo(s.afectaViaPrincipal)),
    fila("magnitud", "Vagones afectados", magnitud || SIN_DATO),
    fila("danos_via", "Metros de vía dañada", s.danosViaM === null ? SIN_DATO : String(s.danosViaM), true),
    fila("clima", "Estado del tiempo", texto(s.clima)),
    fila("acceso_vehicular", "Acceso vehicular", siNo(s.accesoVehicular)),
    fila("otros_datos", "Otra información útil", texto(s.otrosDatos)),
  ];
}

/** Los datos de los once que faltan, con su número y nombre (SO-PE-001 V.1.1.1). */
export const faltantesDe = (s: Pick<SucesoDelDetalle, "datosFaltantes">) =>
  s.datosFaltantes.map((id) => {
    const dato = DATOS_MINIMOS.find((d) => d.id === id);
    return dato ? `${dato.n} ${dato.nombre}` : id;
  });
