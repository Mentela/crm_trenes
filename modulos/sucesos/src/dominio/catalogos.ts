// Catálogos de la clasificación de sucesos, migrados de la demo (domain/catalogos.ts). Cada entrada cita de dónde
// sale. Técnico = pliego de especificaciones técnicas generales; SO-001 y SO-PE-001 = plan de respuesta ante
// emergencias vigente de BCyL (técnico, anexo 1), que rige mientras el concesionario no presente el suyo.

/** Técnico 2.1.1.1 (accidente ferroviario) y 2.1.1.9 (incidencia operacional); SO-001 III.1 y III.2. */
export type Clase = "accidente" | "incidente";

/** Técnico 2.1.1.1 y SO-001 III.1.1-1.2: los siete tipos cerrados de accidente ferroviario. */
export const TIPOS_DE_ACCIDENTE = [
  "colision",
  "semicolision",
  "descarrilamiento",
  "suicida",
  "incendio_derrame",
  "danos_humanos",
  "otros",
] as const;

export type TipoDeAccidente = (typeof TIPOS_DE_ACCIDENTE)[number];

/** La incidencia operacional (técnico 2.1.1.9) es la única categoría de la clase incidente. */
export type Categoria = TipoDeAccidente | "incidencia";

export type Subtipo = {
  id: string;
  nombre: string;
  /** El suceso involucra a terceros (SO-001 IV.4.3: intervención de la Guardia Pasiva Legal y denuncia). */
  conTerceros?: boolean;
  enPasoANivel?: boolean;
  /** Colisión con una persona: abre el circuito de arrollamientos (CCT LF art. 34; Res. SRT 558/2009 y 65/2011). */
  conPersona?: boolean;
};

export type DefinicionDeCategoria = {
  id: Categoria;
  clase: Clase;
  nombre: string;
  norma: string;
  subtipos: readonly Subtipo[];
};

export const CATEGORIAS: readonly DefinicionDeCategoria[] = [
  {
    id: "colision",
    clase: "accidente",
    nombre: "Colisiones y choques",
    norma: "Técnico 2.1.1.1 inc. 1; SO-001 III.1.2",
    subtipos: [
      { id: "entre_trenes", nombre: "Entre trenes" },
      { id: "final_recorrido", nombre: "En final de recorrido" },
      { id: "estacion", nombre: "En estación" },
      { id: "paso_nivel", nombre: "Con vehículo en paso a nivel", conTerceros: true, enPasoANivel: true },
      { id: "paso_peatonal", nombre: "En paso peatonal", conTerceros: true, conPersona: true },
      { id: "zona_via", nombre: "Con vehículo en zona de vía", conTerceros: true },
      { id: "arrollamiento", nombre: "Arrollamiento o rozamiento de personas", conTerceros: true, conPersona: true },
    ],
  },
  {
    id: "semicolision",
    clase: "accidente",
    nombre: "Semicolisiones o semichoques",
    norma: "Técnico 2.1.1.1 inc. 2; SO-001 III.1.2",
    subtipos: [
      { id: "entre_trenes", nombre: "Entre trenes" },
      { id: "material_movil", nombre: "Con equipos de material móvil" },
      { id: "final_recorrido", nombre: "En final de recorrido" },
    ],
  },
  {
    id: "descarrilamiento",
    clase: "accidente",
    nombre: "Descarrilamientos",
    norma: "Técnico 2.1.1.1 inc. 3; SO-001 III.1.2",
    subtipos: [
      { id: "falla_tecnica", nombre: "Por falla técnica" },
      { id: "practica_operativa", nombre: "Por error en prácticas operativas" },
      { id: "transgresion", nombre: "Por transgresión a normas" },
      { id: "causa_externa", nombre: "Por causas externas" },
      { id: "otra", nombre: "Otras causas" },
    ],
  },
  {
    id: "suicida",
    clase: "accidente",
    nombre: "Eventos suicidas",
    norma: "Técnico 2.1.1.1 inc. 4; SO-001 III.1.2",
    subtipos: [
      { id: "paso_nivel", nombre: "En paso a nivel", conTerceros: true, enPasoANivel: true, conPersona: true },
      { id: "paso_peatonal", nombre: "En paso peatonal", conTerceros: true, conPersona: true },
      { id: "zona_via", nombre: "En zona de vía", conTerceros: true, conPersona: true },
      { id: "estacion", nombre: "En estación", conTerceros: true, conPersona: true },
      // Arrojo desde el tren: la persona no es embestida por el tren, no es un arrollamiento.
      { id: "arrojo", nombre: "Arrojo desde el tren", conTerceros: true },
    ],
  },
  {
    id: "incendio_derrame",
    clase: "accidente",
    nombre: "Incendios y derrames",
    norma: "Técnico 2.1.1.1 inc. 5; SO-001 III.1.2",
    subtipos: [
      { id: "material_rodante", nombre: "De material rodante" },
      { id: "infraestructura", nombre: "De infraestructura" },
      { id: "agente_externo", nombre: "Por agentes externos", conTerceros: true },
    ],
  },
  {
    id: "danos_humanos",
    clase: "accidente",
    // SO-001 III.1.2: solo aplican a pasajeros de terceros operadores.
    nombre: "Daños humanos",
    norma: "Técnico 2.1.1.1 inc. 6; SO-001 III.1.2",
    subtipos: [],
  },
  {
    id: "otros",
    clase: "accidente",
    nombre: "Otros",
    norma: "Técnico 2.1.1.1 inc. 7; SO-001 III.1.2 y III.3",
    subtipos: [
      { id: "apedreo", nombre: "Apedreo", conTerceros: true },
      { id: "grafiti", nombre: "Grafiti", conTerceros: true },
      { id: "disturbios", nombre: "Disturbios", conTerceros: true },
      { id: "atentado", nombre: "Atentado", conTerceros: true },
      { id: "vandalismo_hurto", nombre: "Vandalismo o hurto", conTerceros: true },
      { id: "perdida_mercaderia", nombre: "Pérdida de mercadería" },
      { id: "corte_via", nombre: "Corte de vía por desperfecto o clima" },
    ],
  },
  {
    id: "incidencia",
    clase: "incidente",
    nombre: "Incidencia operacional sin consecuencias",
    norma: "Técnico 2.1.1.9; SO-001 III.2 y III.3",
    subtipos: [
      { id: "transgresion_ro", nombre: "Transgresión al Reglamento Operativo" },
      { id: "transposicion_senal", nombre: "Transposición de señal" },
      { id: "desperfecto_locomotora", nombre: "Desperfecto mecánico en locomotora" },
      { id: "desperfecto_vagones", nombre: "Desperfecto mecánico en vagones" },
      { id: "atentado", nombre: "Atentado contra la circulación (sabotaje)", conTerceros: true },
      { id: "infraestructura", nombre: "Afectación de infraestructura de vía" },
      { id: "corte_via_terceros", nombre: "Corte de vía por terceros sin violencia", conTerceros: true },
      { id: "cruce_no_autorizado", nombre: "Apertura de cruce a nivel no autorizado", conTerceros: true },
      { id: "incendio_zona_via", nombre: "Incendio en zona de vía" },
      { id: "obstruccion_terceros", nombre: "Obstrucción de vía por terceros", conTerceros: true },
      { id: "otro", nombre: "Otro" },
    ],
  },
];

export function categoria(id: string | null | undefined): DefinicionDeCategoria | undefined {
  return CATEGORIAS.find((c) => c.id === id);
}

export function subtipo(categoriaId: string, subtipoId: string | null | undefined): Subtipo | undefined {
  if (!subtipoId) return undefined;
  return categoria(categoriaId)?.subtipos.find((s) => s.id === subtipoId);
}

export function esTipoDeAccidente(id: string | null | undefined): id is TipoDeAccidente {
  return (TIPOS_DE_ACCIDENTE as readonly string[]).includes(id ?? "");
}

export function nombreDeTipologia(categoriaId: string, subtipoId: string | null): string {
  const c = categoria(categoriaId);
  if (!c) return categoriaId;
  const s = subtipo(categoriaId, subtipoId);
  return s ? `${c.nombre} · ${s.nombre}` : c.nombre;
}

/**
 * Escala de gravedad del suceso (SO-001 III.1.3 y III.2). Las personas se cuentan aparte, con la escala de
 * víctima fatal y herido leve o grave (SO-001 III.1.3): ver `Victimas`.
 */
export const GRAVEDADES = [
  {
    id: "accidente_grave",
    clase: "accidente",
    nombre: "Accidente grave",
    detalle: "Una o más víctimas fatales o grandes daños materiales; puede incluir daño ambiental grave",
    norma: "SO-001 III.1.3",
  },
  {
    id: "accidente_leve",
    clase: "accidente",
    nombre: "Accidente leve o importante",
    detalle: "Sin víctimas fatales, con uno o más heridos o daños importantes",
    norma: "SO-001 III.1.3",
  },
  {
    id: "incidente_grave",
    clase: "incidente",
    nombre: "Incidente grave",
    detalle: "No conforme crítico de seguridad: exige intervención inmediata",
    norma: "SO-001 III.2",
  },
  {
    id: "incidente",
    clase: "incidente",
    nombre: "Incidente",
    detalle: "Afecta la seguridad sin causar daños materiales ni personales",
    norma: "SO-001 III.2",
  },
] as const satisfies readonly { id: string; clase: Clase; nombre: string; detalle: string; norma: string }[];

export type Gravedad = (typeof GRAVEDADES)[number]["id"];

export function gravedad(id: string | null | undefined) {
  return GRAVEDADES.find((g) => g.id === id);
}

/** Personas afectadas, con la escala de SO-001 III.1.3: víctima fatal y herido (leve o grave). */
export type Victimas = { fatales: number; heridosGraves: number; heridosLeves: number };

export const SIN_VICTIMAS: Victimas = { fatales: 0, heridosGraves: 0, heridosLeves: 0 };

export const heridos = (v: Victimas) => v.heridosGraves + v.heridosLeves;

export const conVictimas = (v: Victimas) => v.fatales > 0 || heridos(v) > 0;

/**
 * Marcas del suceso que publica su evento: incendio, derrame y daño ambiental (técnico 2.1.1.1 inc. 5; SO-001 III.1.3:
 * el accidente grave puede incluir daño ambiental grave). Las usan ambiente (T1-52) y el boletín.
 */
export type Marcas = { incendio: boolean; derrame: boolean; danoAmbiental: boolean };

export const SIN_MARCAS: Marcas = { incendio: false, derrame: false, danoAmbiental: false };

/**
 * Lo que SO-001 III.2 distingue del incidente: el «no conforme» o «deficiencia de seguridad» es un riesgo latente,
 * no una incidencia (técnico 2.1.1.9). No entra al registro de incidencias y va al SGSO.
 */
export const NO_CONFORMIDADES = {
  no_conformidad: "No conformidad",
  deficiencia_seguridad: "Deficiencia de seguridad",
} as const;

export type NoConformidad = keyof typeof NO_CONFORMIDADES;

export const esNoConformidad = (valor: string | null | undefined): valor is NoConformidad =>
  valor === "no_conformidad" || valor === "deficiencia_seguridad";
