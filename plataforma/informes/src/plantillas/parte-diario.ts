// Parte diario de novedades (formulario SO-PE-001/01), versión 1. Plantilla de ejemplo de la plataforma, tomada del
// parte de la demo: novedades del día, anteriores en curso, ampliaciones, interrupciones de vía y medidas. El módulo
// de sucesos arma los datos con su fecha de corte; esta plantilla solo los presenta.
//
// INMUTABLE: con esta versión ya se pueden haber emitido partes. Un cambio de formato va en `parteDiarioV2`, y esta
// queda registrada para regenerarlos (REQ-PLA-009; la huella fija está en parte-diario.test.ts).
import type { Bloque, Columna } from "../documento.ts";
import { decimalArgentino, diaLargo, fechaHoraArgentina, horaArgentina } from "../formatos.ts";
import { definirPlantilla } from "../plantillas.ts";
import { dia, instante, lista, numero, objeto, texto, textoONulo } from "../validacion.ts";

export type SucesoDelParte = {
  numero: string;
  /** Instante ISO 8601 con zona. */
  hora: string;
  tipologia: string;
  gravedad: string;
  lugar: string;
  tren: string;
  operador: string;
  novedad: string;
  estado: string;
};

export type DatosParteDiario = {
  /** Día del parte, AAAA-MM-DD. */
  dia: string;
  linea: string;
  accidentes: SucesoDelParte[];
  incidentes: SucesoDelParte[];
  anteriores: SucesoDelParte[];
  ampliaciones: { suceso: string; boletin: string; tipo: string; hora: string; texto: string }[];
  /** `fin` null: la interrupción sigue en curso al corte. */
  interrupciones: { suceso: string; lugar: string; inicio: string; fin: string | null; horas: number }[];
  medidas: { suceso: string; descripcion: string; responsable: string; vence: string | null }[];
};

function suceso(valor: unknown, campo: string): SucesoDelParte {
  const s = objeto(valor, campo);
  return {
    numero: texto(s.numero, `${campo}.numero`),
    hora: instante(s.hora, `${campo}.hora`),
    tipologia: texto(s.tipologia, `${campo}.tipologia`),
    gravedad: texto(s.gravedad, `${campo}.gravedad`),
    lugar: texto(s.lugar, `${campo}.lugar`),
    tren: texto(s.tren, `${campo}.tren`, { vacio: true }),
    operador: texto(s.operador, `${campo}.operador`, { vacio: true }),
    novedad: texto(s.novedad, `${campo}.novedad`, { vacio: true }),
    estado: texto(s.estado, `${campo}.estado`),
  };
}

function validar(valor: unknown): DatosParteDiario {
  const d = objeto(valor, "datos");
  return {
    dia: dia(d.dia, "dia"),
    linea: texto(d.linea, "linea"),
    accidentes: lista(d.accidentes, "accidentes", suceso),
    incidentes: lista(d.incidentes, "incidentes", suceso),
    anteriores: lista(d.anteriores, "anteriores", suceso),
    ampliaciones: lista(d.ampliaciones, "ampliaciones", (v, campo) => {
      const a = objeto(v, campo);
      return {
        suceso: texto(a.suceso, `${campo}.suceso`),
        boletin: texto(a.boletin, `${campo}.boletin`),
        tipo: texto(a.tipo, `${campo}.tipo`),
        hora: instante(a.hora, `${campo}.hora`),
        texto: texto(a.texto, `${campo}.texto`),
      };
    }),
    interrupciones: lista(d.interrupciones, "interrupciones", (v, campo) => {
      const i = objeto(v, campo);
      const fin = textoONulo(i.fin, `${campo}.fin`);
      return {
        suceso: texto(i.suceso, `${campo}.suceso`),
        lugar: texto(i.lugar, `${campo}.lugar`),
        inicio: instante(i.inicio, `${campo}.inicio`),
        fin: fin === null ? null : instante(fin, `${campo}.fin`),
        horas: numero(i.horas, `${campo}.horas`, { minimo: 0 }),
      };
    }),
    medidas: lista(d.medidas, "medidas", (v, campo) => {
      const m = objeto(v, campo);
      const vence = textoONulo(m.vence, `${campo}.vence`);
      return {
        suceso: texto(m.suceso, `${campo}.suceso`),
        descripcion: texto(m.descripcion, `${campo}.descripcion`),
        responsable: texto(m.responsable, `${campo}.responsable`),
        vence: vence === null ? null : instante(vence, `${campo}.vence`),
      };
    }),
  };
}

const COLUMNAS_SUCESOS: Columna[] = [
  { titulo: "Suceso", ancho: 1.3, mono: true },
  { titulo: "Hora", ancho: 1.1, mono: true },
  { titulo: "Tipología", ancho: 1.5 },
  { titulo: "Lugar", ancho: 1.8 },
  { titulo: "Tren", ancho: 1.3 },
  { titulo: "Novedad", ancho: 2.4 },
  { titulo: "Estado", ancho: 1.1 },
];

const tablaDeSucesos = (sucesos: SucesoDelParte[]): Bloque => ({
  tipo: "tabla",
  columnas: COLUMNAS_SUCESOS,
  filas: sucesos.map((s) => [
    s.numero,
    fechaHoraArgentina(s.hora),
    `${s.tipologia}\n${s.gravedad}`,
    s.lugar,
    s.operador ? `${s.tren}\n${s.operador}` : s.tren,
    s.novedad,
    s.estado,
  ]),
  siVacia: "Sin novedades.",
});

export const parteDiarioV1 = definirPlantilla<DatosParteDiario>({
  id: "parte-diario",
  version: 1,
  validar,
  componer: (datos, { corte }) => ({
    titulo: "Parte diario de novedades",
    subtitulos: [`Gerencia de Línea ${datos.linea} · Seguridad Operacional`],
    referencias: [
      `Día: ${diaLargo(datos.dia)}`,
      `Corte: ${fechaHoraArgentina(corte)} (hora argentina)`,
      "Formulario SO-PE-001/01",
    ],
    bloques: [
      { tipo: "seccion", titulo: "Accidentes" },
      tablaDeSucesos(datos.accidentes),
      { tipo: "seccion", titulo: "Incidentes" },
      tablaDeSucesos(datos.incidentes),
      { tipo: "seccion", titulo: "Novedades anteriores en curso" },
      tablaDeSucesos(datos.anteriores),
      { tipo: "seccion", titulo: "Ampliaciones" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.3, mono: true },
          { titulo: "Boletín", ancho: 1.3, mono: true },
          { titulo: "Tipo", ancho: 1.2 },
          { titulo: "Texto", ancho: 5.2 },
        ],
        filas: datos.ampliaciones.map((a) => [a.suceso, `${a.boletin} · ${horaArgentina(a.hora)}`, a.tipo, a.texto]),
        siVacia: "Sin ampliaciones.",
      },
      { tipo: "seccion", titulo: "Interrupciones de vía" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.3, mono: true },
          { titulo: "Lugar", ancho: 3 },
          { titulo: "Inicio", ancho: 1.4, mono: true },
          { titulo: "Fin", ancho: 1.4, mono: true },
          { titulo: "Horas", ancho: 0.8, mono: true },
        ],
        filas: datos.interrupciones.map((i) => [
          i.suceso,
          i.lugar,
          fechaHoraArgentina(i.inicio),
          i.fin === null ? "EN CURSO" : fechaHoraArgentina(i.fin),
          decimalArgentino(i.horas, 1),
        ]),
        siVacia: "Sin interrupciones.",
      },
      { tipo: "seccion", titulo: "Medidas preventivas y correctivas del día" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.3, mono: true },
          { titulo: "Medida", ancho: 4 },
          { titulo: "Responsable", ancho: 1.8 },
          { titulo: "Vence", ancho: 1.4, mono: true },
        ],
        filas: datos.medidas.map((m) => [
          m.suceso,
          m.descripcion,
          m.responsable,
          m.vence === null ? "—" : fechaHoraArgentina(m.vence),
        ]),
        siVacia: "Sin medidas nuevas.",
      },
    ],
  }),
});
