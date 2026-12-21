// Informe de estado de situación de los sucesos de una línea (SO-PE-001 V.7; SO-001 IV.4.8), versión 1: los sucesos
// abiertos al corte, ordenados por el vencimiento más próximo, y cada reloj con su estado. Los datos los arma
// `estadoDeSituacion` (dominio/tablero.ts) con la fecha de corte; esta plantilla solo los presenta.
//
// INMUTABLE: con esta versión ya se pueden haber emitido informes. Un cambio de formato va en una versión 2, y esta
// queda registrada para regenerarlos (REQ-PLA-009; la huella fija está en plantillaDeEstadoDeSituacion.test.ts).
import {
  datosInvalidos,
  decimalArgentino,
  definirPlantilla,
  fechaHoraArgentina,
  instante,
  lista,
  numero,
  objeto,
  texto,
  textoONulo,
} from "@crm/informes";
import type { Clase } from "./catalogos.ts";
import { ESTADOS_DEL_RELOJ, type EstadoDelReloj, type TipoDeReloj } from "./relojes.ts";
import { type DatosDelEstadoDeSituacion, NOMBRES_DE_RELOJ } from "./tablero.ts";

export const PLANTILLA_DE_ESTADO_DE_SITUACION = "estado-de-situacion-de-sucesos";

function uno<T extends string>(valor: unknown, campo: string, opciones: readonly T[]): T {
  const t = texto(valor, campo);
  if (!(opciones as readonly string[]).includes(t)) throw datosInvalidos(campo, `No es uno de: ${opciones.join(", ")}`);
  return t as T;
}

const ESTADOS = Object.keys(ESTADOS_DEL_RELOJ) as EstadoDelReloj[];
/** Los que siempre trae el resumen; `a_validar` (T1-172) solo si hay alguno, y los datos anteriores no lo tienen. */
const ESTADOS_DEL_RESUMEN = ESTADOS.filter((e) => e !== "a_validar");
const TIPOS = Object.keys(NOMBRES_DE_RELOJ) as TipoDeReloj[];
const CLASES: readonly Clase[] = ["accidente", "incidente"];

const instanteONulo = (valor: unknown, campo: string) => {
  const t = textoONulo(valor, campo);
  return t === null ? null : instante(t, campo);
};

function validar(valor: unknown): DatosDelEstadoDeSituacion {
  const d = objeto(valor, "datos");
  const resumen = objeto(d.resumen, "resumen");
  const relojesDelResumen = objeto(resumen.relojes, "resumen.relojes");
  return {
    empresa: texto(d.empresa, "empresa"),
    linea: texto(d.linea, "linea"),
    corte: instante(d.corte, "corte"),
    resumen: {
      sucesos: numero(resumen.sucesos, "resumen.sucesos", { minimo: 0 }),
      relojes: {
        ...(Object.fromEntries(
          ESTADOS_DEL_RESUMEN.map((e) => [e, numero(relojesDelResumen[e], `resumen.relojes.${e}`, { minimo: 0 })]),
        ) as Record<Exclude<EstadoDelReloj, "a_validar">, number>),
        ...(relojesDelResumen.a_validar === undefined
          ? {}
          : { a_validar: numero(relojesDelResumen.a_validar, "resumen.relojes.a_validar", { minimo: 0 }) }),
      },
    },
    sucesos: lista(d.sucesos, "sucesos", (v, campo) => {
      const s = objeto(v, campo);
      return {
        numero: texto(s.numero, `${campo}.numero`),
        horaSuceso: instante(s.horaSuceso, `${campo}.horaSuceso`),
        ramal: texto(s.ramal, `${campo}.ramal`),
        km: numero(s.km, `${campo}.km`, { minimo: 0 }),
        clase: uno(s.clase, `${campo}.clase`, CLASES),
        tipologia: texto(s.tipologia, `${campo}.tipologia`),
        gravedad: texto(s.gravedad, `${campo}.gravedad`),
        proximoVencimiento: instanteONulo(s.proximoVencimiento, `${campo}.proximoVencimiento`),
        relojes: lista(s.relojes, `${campo}.relojes`, (w, c) => {
          const r = objeto(w, c);
          return {
            clave: texto(r.clave, `${c}.clave`),
            tipo: uno(r.tipo, `${c}.tipo`, TIPOS),
            nombre: texto(r.nombre, `${c}.nombre`),
            inicio: instante(r.inicio, `${c}.inicio`),
            vence: instante(r.vence, `${c}.vence`),
            cumplidoEn: instanteONulo(r.cumplidoEn, `${c}.cumplidoEn`),
            estado: uno(r.estado, `${c}.estado`, ESTADOS),
            ...(r.aValidarEn === undefined ? {} : { aValidarEn: instanteONulo(r.aValidarEn, `${c}.aValidarEn`) }),
          };
        }),
      };
    }),
  };
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

function resumen({ sucesos, relojes }: DatosDelEstadoDeSituacion["resumen"]): string {
  return (
    `${plural(sucesos, "suceso abierto", "sucesos abiertos")}. Relojes: ${relojes.en_curso} en curso, ` +
    `${relojes.por_vencer} por vencer, ${plural(relojes.vencido, "vencido", "vencidos")}, ` +
    `${plural(relojes.cumplido, "cumplido", "cumplidos")} y ` +
    `${plural(relojes.cumplido_tarde, "cumplido tarde", "cumplidos tarde")}.` +
    // T1-172: aparte, ni cumplidos ni vencidos; sin ninguno, el texto no cambia.
    (relojes.a_validar ? ` Aparte, ${relojes.a_validar} a validar (envío retroactivo con constancia).` : "")
  );
}

export const estadoDeSituacionV1 = definirPlantilla<DatosDelEstadoDeSituacion>({
  id: PLANTILLA_DE_ESTADO_DE_SITUACION,
  version: 1,
  validar,
  componer: (datos, { corte }) => ({
    titulo: "Estado de situación de los sucesos",
    subtitulos: [`Línea ${capital(datos.linea)} · Seguridad Operacional`],
    referencias: [`Corte: ${fechaHoraArgentina(corte)} (hora argentina)`, "SO-PE-001 V.7; SO-001 IV.4.8"],
    bloques: [
      { tipo: "seccion", titulo: "Resumen" },
      { tipo: "parrafo", texto: resumen(datos.resumen) },
      { tipo: "seccion", titulo: "Sucesos abiertos" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.3, mono: true },
          { titulo: "Hora", ancho: 1.2, mono: true },
          { titulo: "Lugar", ancho: 1.8 },
          { titulo: "Tipología", ancho: 2.6 },
          { titulo: "Próximo vencimiento", ancho: 1.4, mono: true },
        ],
        filas: datos.sucesos.map((s) => [
          s.numero,
          fechaHoraArgentina(s.horaSuceso),
          `Ramal ${s.ramal.toUpperCase()}, km ${decimalArgentino(s.km, 3)}`,
          `${s.tipologia}\n${s.gravedad}`,
          s.proximoVencimiento === null ? "—" : fechaHoraArgentina(s.proximoVencimiento),
        ]),
        siVacia: "Sin sucesos abiertos al corte.",
      },
      { tipo: "seccion", titulo: "Relojes" },
      {
        tipo: "tabla",
        columnas: [
          { titulo: "Suceso", ancho: 1.3, mono: true },
          { titulo: "Reloj", ancho: 2.8 },
          { titulo: "Vence", ancho: 1.4, mono: true },
          { titulo: "Estado", ancho: 1.2 },
          { titulo: "Cumplido", ancho: 1.4, mono: true },
        ],
        filas: datos.sucesos.flatMap((s) =>
          s.relojes.map((r) => [
            s.numero,
            r.nombre,
            fechaHoraArgentina(r.vence),
            ESTADOS_DEL_RELOJ[r.estado],
            r.cumplidoEn !== null
              ? fechaHoraArgentina(r.cumplidoEn)
              : r.aValidarEn
                ? `Declarado ${fechaHoraArgentina(r.aValidarEn)}, a validar`
                : "—",
          ]),
        ),
        siVacia: "Sin relojes al corte.",
      },
    ],
  }),
});
