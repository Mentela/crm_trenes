// Plantillas de lo que se remite a la CNRT (T1-72): el parte diario de novedades (REQ-SUC-018; SO-001 IV.3.2.1; SO-PE-001
// V.1.5, V.1.12 y formulario /01) y el registro semestral de accidentes e incidencias (REQ-SUC-014; técnico 8.4.1; contrato
// 7.6.5.1). Los datos los arma `remisionALaCnrt.ts`; acá solo se presentan.
//
// Técnico 8.4.1 (REQ-SUC-015): la AC y la JST pueden disponer la forma y el alcance del registro. Sus campos y su orden son
// `CAMPOS_DEL_REGISTRO_V1`: una forma nueva es una versión 2 con sus campos, que se suma a `PLANTILLAS_A_LA_CNRT`.
//
// INMUTABLES: con estas versiones ya se pueden haber emitido documentos. Un cambio de formato va en una versión nueva, y
// estas quedan registradas para regenerarlos (REQ-PLA-009; las huellas fijas están en plantillasALaCnrt.test.ts).
import {
  type Bloque,
  type Columna,
  crearRegistroDePlantillas,
  datosInvalidos,
  decimalArgentino,
  definirPlantilla,
  dia,
  diaLargo,
  fechaHoraArgentina,
  instante,
  lista,
  numero,
  objeto,
  texto,
  textoONulo,
} from "@crm/informes";
import type { Clase, Marcas, Victimas } from "./catalogos.ts";
import type { DocumentoRemitido } from "./parteYRegistro.ts";

/** La plantilla de cada documento: el id no cambia; la versión, sí. */
export const PLANTILLA_DEL_DOCUMENTO: Record<DocumentoRemitido, string> = {
  parte_diario: "parte-diario-de-novedades",
  registro_semestral: "registro-semestral-de-sucesos",
};

type Encabezado = {
  empresa: string;
  /** El nombre («San Martín»), escrito al emitir como los de catálogo: si cambia, lo ya emitido se regenera igual. */
  linea: string;
  /** Lo cargado hasta acá. */
  corte: string;
  /** Cuándo se leyeron los datos: un campo corregido después del corte sale con el valor de esta hora. */
  leidoEn: string;
};

export type NovedadEmitida = {
  /** Con la empresa que lo cargó si no es la del documento: cada una numera por su cuenta. */
  numero: string;
  hora: string;
  ramal: string;
  km: number;
  clase: Clase;
  tipologia: string;
  gravedad: string;
  interrumpe: boolean;
  victimas: Victimas;
  normalizadoEn: string | null;
  cerradoEn: string | null;
};

export type DatosDelParteEmitido = Encabezado & {
  /** `AAAA-MM-DD`: el día que informa. */
  dia: string;
  novedadesDelDia: NovedadEmitida[];
  novedadesAnteriores: NovedadEmitida[];
  ampliaciones: { numero: string; tipo: string; en: string }[];
  cortesDeVia: { numero: string; ramal: string; km: number; desde: string; minutos: number }[];
};

export type FilaEmitida = {
  numero: string;
  fecha: string;
  ramal: string;
  km: number;
  registro: string;
  clase: Clase;
  tipologia: string;
  gravedad: string;
  causas: string[] | null;
  consecuencias: {
    victimas: Victimas;
    conTerceros: boolean;
    interrumpe: boolean;
    interrupcionMinutos: number | null;
    /** Si se normalizó hasta el corte. */
    normalizadoEn: string | null;
    danosViaM: number | null;
    marcas: Marcas;
  };
  medidas: { descripcion: string; cumplidaEn: string; verificadaEn: string | null }[];
  informeConjunto: { version: number; firmadoEn: string } | null;
};

export type DatosDelRegistroEmitido = Encabezado & {
  semestre: { numero: number; desde: string; hasta: string };
  filas: FilaEmitida[];
};

// --- Validación -----------------------------------------------------------------------------------------------------

const instanteONulo = (valor: unknown, campo: string) => {
  const t = textoONulo(valor, campo);
  return t === null ? null : instante(t, campo);
};

const numeroONulo = (valor: unknown, campo: string) => (valor === null ? null : numero(valor, campo, { minimo: 0 }));

function siONo(valor: unknown, campo: string): boolean {
  if (typeof valor !== "boolean") throw datosInvalidos(campo, "Tiene que ser verdadero o falso");
  return valor;
}

function clase(valor: unknown, campo: string): Clase {
  if (valor !== "accidente" && valor !== "incidente")
    throw datosInvalidos(campo, "Tiene que ser accidente o incidente");
  return valor;
}

function victimas(valor: unknown, campo: string): Victimas {
  const v = objeto(valor, campo);
  return {
    fatales: numero(v.fatales, `${campo}.fatales`, { minimo: 0 }),
    heridosGraves: numero(v.heridosGraves, `${campo}.heridosGraves`, { minimo: 0 }),
    heridosLeves: numero(v.heridosLeves, `${campo}.heridosLeves`, { minimo: 0 }),
  };
}

const encabezado = (d: Record<string, unknown>): Encabezado => ({
  empresa: texto(d.empresa, "empresa"),
  linea: texto(d.linea, "linea"),
  corte: instante(d.corte, "corte"),
  leidoEn: instante(d.leidoEn, "leidoEn"),
});

const lugar = (o: Record<string, unknown>, campo: string) => ({
  ramal: texto(o.ramal, `${campo}.ramal`),
  km: numero(o.km, `${campo}.km`, { minimo: 0 }),
});

function novedad(valor: unknown, campo: string): NovedadEmitida {
  const n = objeto(valor, campo);
  return {
    numero: texto(n.numero, `${campo}.numero`),
    hora: instante(n.hora, `${campo}.hora`),
    ...lugar(n, campo),
    clase: clase(n.clase, `${campo}.clase`),
    tipologia: texto(n.tipologia, `${campo}.tipologia`),
    gravedad: texto(n.gravedad, `${campo}.gravedad`),
    interrumpe: siONo(n.interrumpe, `${campo}.interrumpe`),
    victimas: victimas(n.victimas, `${campo}.victimas`),
    normalizadoEn: instanteONulo(n.normalizadoEn, `${campo}.normalizadoEn`),
    cerradoEn: instanteONulo(n.cerradoEn, `${campo}.cerradoEn`),
  };
}

function validarParte(valor: unknown): DatosDelParteEmitido {
  const d = objeto(valor, "datos");
  return {
    ...encabezado(d),
    dia: dia(d.dia, "dia"),
    novedadesDelDia: lista(d.novedadesDelDia, "novedadesDelDia", novedad),
    novedadesAnteriores: lista(d.novedadesAnteriores, "novedadesAnteriores", novedad),
    ampliaciones: lista(d.ampliaciones, "ampliaciones", (v, campo) => {
      const a = objeto(v, campo);
      return {
        numero: texto(a.numero, `${campo}.numero`),
        tipo: texto(a.tipo, `${campo}.tipo`),
        en: instante(a.en, `${campo}.en`),
      };
    }),
    cortesDeVia: lista(d.cortesDeVia, "cortesDeVia", (v, campo) => {
      const c = objeto(v, campo);
      return {
        numero: texto(c.numero, `${campo}.numero`),
        ...lugar(c, campo),
        desde: instante(c.desde, `${campo}.desde`),
        minutos: numero(c.minutos, `${campo}.minutos`, { minimo: 0 }),
      };
    }),
  };
}

function fila(valor: unknown, campo: string): FilaEmitida {
  const f = objeto(valor, campo);
  const c = objeto(f.consecuencias, `${campo}.consecuencias`);
  const m = objeto(c.marcas, `${campo}.consecuencias.marcas`);
  const informe = f.informeConjunto === null ? null : objeto(f.informeConjunto, `${campo}.informeConjunto`);
  return {
    numero: texto(f.numero, `${campo}.numero`),
    fecha: instante(f.fecha, `${campo}.fecha`),
    ...lugar(f, campo),
    registro: texto(f.registro, `${campo}.registro`),
    clase: clase(f.clase, `${campo}.clase`),
    tipologia: texto(f.tipologia, `${campo}.tipologia`),
    gravedad: texto(f.gravedad, `${campo}.gravedad`),
    causas: f.causas === null ? null : lista(f.causas, `${campo}.causas`, (v, k) => texto(v, k)),
    consecuencias: {
      victimas: victimas(c.victimas, `${campo}.consecuencias.victimas`),
      conTerceros: siONo(c.conTerceros, `${campo}.consecuencias.conTerceros`),
      interrumpe: siONo(c.interrumpe, `${campo}.consecuencias.interrumpe`),
      interrupcionMinutos: numeroONulo(c.interrupcionMinutos, `${campo}.consecuencias.interrupcionMinutos`),
      normalizadoEn: instanteONulo(c.normalizadoEn, `${campo}.consecuencias.normalizadoEn`),
      danosViaM: numeroONulo(c.danosViaM, `${campo}.consecuencias.danosViaM`),
      marcas: {
        incendio: siONo(m.incendio, `${campo}.consecuencias.marcas.incendio`),
        derrame: siONo(m.derrame, `${campo}.consecuencias.marcas.derrame`),
        danoAmbiental: siONo(m.danoAmbiental, `${campo}.consecuencias.marcas.danoAmbiental`),
      },
    },
    medidas: lista(f.medidas, `${campo}.medidas`, (v, k) => {
      const medida = objeto(v, k);
      return {
        descripcion: texto(medida.descripcion, `${k}.descripcion`),
        cumplidaEn: instante(medida.cumplidaEn, `${k}.cumplidaEn`),
        verificadaEn: instanteONulo(medida.verificadaEn, `${k}.verificadaEn`),
      };
    }),
    informeConjunto: informe && {
      version: numero(informe.version, `${campo}.informeConjunto.version`, { minimo: 1 }),
      firmadoEn: instante(informe.firmadoEn, `${campo}.informeConjunto.firmadoEn`),
    },
  };
}

function validarRegistro(valor: unknown): DatosDelRegistroEmitido {
  const d = objeto(valor, "datos");
  const s = objeto(d.semestre, "semestre");
  return {
    ...encabezado(d),
    semestre: {
      numero: numero(s.numero, "semestre.numero", { minimo: 1 }),
      desde: dia(s.desde, "semestre.desde"),
      hasta: dia(s.hasta, "semestre.hasta"),
    },
    filas: lista(d.filas, "filas", fila),
  };
}

// --- Presentación ---------------------------------------------------------------------------------------------------

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const lugarDe = (o: { ramal: string; km: number }) => `Ramal ${o.ramal.toUpperCase()}, km ${decimalArgentino(o.km, 3)}`;

/** Formulario /01: las duraciones van en días y horas. */
function duracion(minutos: number): string {
  const [dias, horas, resto] = [Math.floor(minutos / 1440), Math.floor((minutos % 1440) / 60), minutos % 60];
  return `${plural(dias, "día", "días")} ${horas}:${String(resto).padStart(2, "0")}`;
}

/** Cuántas víctimas, nunca quiénes (Ley 25.326). */
function victimasDe(v: Victimas): string {
  const partes = [
    ...(v.fatales ? [plural(v.fatales, "fatal", "fatales")] : []),
    ...(v.heridosGraves ? [plural(v.heridosGraves, "herido grave", "heridos graves")] : []),
    ...(v.heridosLeves ? [plural(v.heridosLeves, "herido leve", "heridos leves")] : []),
  ];
  return partes.length ? partes.join(", ") : "Sin víctimas";
}

const RESERVA = "Los datos personales de las personas involucradas son reservados (Ley 25.326).";

const COLUMNAS_DE_NOVEDADES: Columna[] = [
  { titulo: "Suceso", ancho: 1.4 },
  { titulo: "Hora", ancho: 1.2, mono: true },
  { titulo: "Lugar", ancho: 1.6 },
  { titulo: "Tipología", ancho: 2.2 },
  { titulo: "Víctimas", ancho: 1.3 },
  { titulo: "Situación", ancho: 1.9 },
];

const situacion = (n: NovedadEmitida) =>
  [
    n.interrumpe ? "Interrumpe la circulación" : "No interrumpe la circulación",
    ...(n.normalizadoEn ? [`Normalizado ${fechaHoraArgentina(n.normalizadoEn)}`] : []),
    ...(n.cerradoEn ? [`Cerrado ${fechaHoraArgentina(n.cerradoEn)}`] : []),
  ].join("\n");

const novedades = (titulo: string, lasDe: readonly NovedadEmitida[], siVacia: string): Bloque[] => [
  { tipo: "seccion", titulo },
  {
    tipo: "tabla",
    columnas: COLUMNAS_DE_NOVEDADES,
    filas: lasDe.map((n) => [
      n.numero,
      fechaHoraArgentina(n.hora),
      lugarDe(n),
      `${capital(n.clase)}: ${n.tipologia}\n${n.gravedad}`,
      victimasDe(n.victimas),
      situacion(n),
    ]),
    siVacia,
  },
];

export const parteDiarioDeNovedadesV1 = definirPlantilla<DatosDelParteEmitido>({
  id: PLANTILLA_DEL_DOCUMENTO.parte_diario,
  version: 1,
  validar: validarParte,
  componer: (datos, { corte }) => ({
    titulo: "Parte diario de novedades",
    subtitulos: [`Línea ${capital(datos.linea)} · Seguridad Operacional`],
    referencias: [
      `Corresponde a día: ${diaLargo(datos.dia)}`,
      `Fecha de emisión: ${fechaHoraArgentina(datos.leidoEn)}`,
      `Cargado hasta: ${fechaHoraArgentina(corte)} (hora argentina)`,
      "Formulario SO-PE-001/01",
    ],
    bloques: [
      ...novedades("Novedades del día", datos.novedadesDelDia, "Sin novedades en el día."),
      ...novedades("Novedades anteriores", datos.novedadesAnteriores, "Sin sucesos anteriores abiertos."),
      { tipo: "seccion", titulo: "Ampliaciones de novedades del día y anteriores" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.4 },
          { titulo: "Hora", ancho: 1.4, mono: true },
          { titulo: "Ampliación", ancho: 4 },
        ],
        filas: datos.ampliaciones.map((a) => [a.numero, fechaHoraArgentina(a.en), a.tipo]),
        siVacia: "Sin ampliaciones.",
      },
      { tipo: "seccion", titulo: "Cortes de vía vigentes al terminar el día" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.4 },
          { titulo: "Lugar", ancho: 2.6 },
          { titulo: "Desde", ancho: 1.4, mono: true },
          { titulo: "Duración", ancho: 1.4, mono: true },
        ],
        filas: datos.cortesDeVia.map((c) => [c.numero, lugarDe(c), fechaHoraArgentina(c.desde), duracion(c.minutos)]),
        siVacia: "Sin cortes de vía.",
      },
      { tipo: "parrafo", texto: RESERVA, tenue: true },
    ],
  }),
});

/** Lo que sigue cortado al corte se dice así: nunca como si hubiera terminado. */
function interrupcion(c: FilaEmitida["consecuencias"]): string {
  if (!c.interrumpe) return "Sin interrupción";
  if (c.interrupcionMinutos !== null) return `Interrumpió la circulación ${duracion(c.interrupcionMinutos)}`;
  return c.normalizadoEn
    ? `Interrumpió la circulación hasta ${fechaHoraArgentina(c.normalizadoEn)}, sin duración registrada`
    : "Interrumpe la circulación: sin normalizar al corte";
}

function consecuencias({ consecuencias: c }: FilaEmitida): string {
  const marcas = [
    ...(c.marcas.incendio ? ["Incendio"] : []),
    ...(c.marcas.derrame ? ["Derrame"] : []),
    ...(c.marcas.danoAmbiental ? ["Daño ambiental"] : []),
  ];
  return [
    victimasDe(c.victimas),
    ...(c.conTerceros ? ["Con terceros"] : []),
    interrupcion(c),
    // Con un decimal, como la base y la pantalla.
    `Vía dañada: ${c.danosViaM === null ? "sin dato" : `${decimalArgentino(c.danosViaM, 1)} m`}`,
    ...marcas,
  ].join("\n");
}

type CampoDelRegistro = Columna & { valor: (f: FilaEmitida) => string };

/** Los siete campos del técnico 8.4.1, en su orden; el número del suceso va con la fecha. */
const CAMPOS_DEL_REGISTRO_V1: readonly CampoDelRegistro[] = [
  { titulo: "Fecha", ancho: 1.5, valor: (f) => `${fechaHoraArgentina(f.fecha)}\n${f.numero}` },
  { titulo: "Lugar", ancho: 1.1, valor: lugarDe },
  { titulo: "Tipología", ancho: 1.5, valor: (f) => `${capital(f.clase)}: ${f.tipologia}\n${f.gravedad}` },
  {
    titulo: "Causas presuntas",
    ancho: 1.7,
    valor: (f) => (f.causas === null ? "Investigación sin concluir al corte" : f.causas.join("\n")),
  },
  { titulo: "Consecuencias", ancho: 1.6, valor: consecuencias },
  {
    titulo: "Medidas adoptadas",
    ancho: 1.8,
    valor: (f) =>
      f.medidas
        .map(
          (m) =>
            `${m.descripcion} (cumplida ${fechaHoraArgentina(m.cumplidaEn)}` +
            `${m.verificadaEn ? `, verificada ${fechaHoraArgentina(m.verificadaEn)}` : ""})`,
        )
        .join("\n") || "Ninguna cumplida al corte",
  },
  {
    titulo: "Informe conjunto",
    ancho: 1.1,
    valor: ({ informeConjunto: i }) =>
      i ? `Versión ${i.version}, firmado ${fechaHoraArgentina(i.firmadoEn)}` : "Sin informe conjunto firmado al corte",
  },
];

const filasDelRegistro = (titulo: string, filas: readonly FilaEmitida[], siVacia: string): Bloque[] => [
  { tipo: "seccion", titulo },
  {
    tipo: "tabla",
    columnas: CAMPOS_DEL_REGISTRO_V1.map(({ valor, ...columna }) => columna),
    filas: filas.map((f) => CAMPOS_DEL_REGISTRO_V1.map((campo) => campo.valor(f))),
    siVacia,
  },
];

export const registroSemestralDeSucesosV1 = definirPlantilla<DatosDelRegistroEmitido>({
  id: PLANTILLA_DEL_DOCUMENTO.registro_semestral,
  version: 1,
  validar: validarRegistro,
  componer: (datos, { corte }) => {
    const accidentes = datos.filas.filter((f) => f.registro === "accidentes");
    const incidencias = datos.filas.filter((f) => f.registro !== "accidentes");
    return {
      titulo: "Registro de accidentes e incidencias",
      subtitulos: [`Línea ${capital(datos.linea)} · Seguridad Operacional`],
      referencias: [
        `Semestre ${datos.semestre.numero} de la concesión: ${diaLargo(datos.semestre.desde)} a ${diaLargo(datos.semestre.hasta)}`,
        `Corte: ${fechaHoraArgentina(corte)} (hora argentina)`,
        `Fecha de emisión: ${fechaHoraArgentina(datos.leidoEn)}`,
        "Técnico 8.4.1; contrato 7.6.5.1",
      ],
      bloques: [
        {
          tipo: "parrafo",
          texto:
            `${plural(accidentes.length, "accidente", "accidentes")} y ` +
            `${plural(incidencias.length, "incidencia", "incidencias")} en el semestre.`,
        },
        ...filasDelRegistro("Accidentes ferroviarios", accidentes, "Sin accidentes en el semestre."),
        ...filasDelRegistro("Incidencias operacionales", incidencias, "Sin incidencias en el semestre."),
        { tipo: "parrafo", texto: RESERVA, tenue: true },
      ],
    };
  },
});

/** Todas las versiones de las dos plantillas: las viejas quedan para regenerar lo ya emitido. */
export const PLANTILLAS_A_LA_CNRT = crearRegistroDePlantillas([parteDiarioDeNovedadesV1, registroSemestralDeSucesosV1]);
