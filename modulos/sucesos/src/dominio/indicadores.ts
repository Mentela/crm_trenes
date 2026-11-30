// Indicadores de gestión de los sucesos (T1-35, REQ-SUC-035). SO-PE-001 V.1.12: Seguridad Operacional concentra la
// información de los sucesos para los indicadores de gestión. Regla pura: suma los conteos que arma la consulta
// (agrupados por clase, tipología, gravedad, línea, ramal y mes) en cada dimensión, con todas las categorías y
// gravedades del catálogo en su orden y todos los meses del período, así un cero se ve como cero y no como ausencia.
import { ErrorDeDominio } from "@crm/nucleo";
import { CATEGORIAS, type Categoria, type Clase, GRAVEDADES, type Gravedad, nombreDeTipologia } from "./catalogos.ts";

/** Una fila de la consulta: cuántos sucesos hay con esa combinación. `mes` es `AAAA-MM`, en hora argentina. */
export type FilaDeIndicadores = {
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  linea: string;
  ramal: string;
  mes: string;
  cantidad: number;
};

/** Primer y último día del período, `AAAA-MM-DD` (por la fecha del suceso en Argentina). */
export type Periodo = { desde: string; hasta: string };

export type IndicadoresDeSucesos = {
  total: number;
  porClase: { id: Clase; nombre: string; cantidad: number }[];
  porCategoria: { id: Categoria; clase: Clase; nombre: string; cantidad: number }[];
  porTipologia: { categoria: Categoria; subtipo: string | null; nombre: string; cantidad: number }[];
  porGravedad: { id: Gravedad; nombre: string; cantidad: number }[];
  porLinea: { linea: string; cantidad: number }[];
  porRamal: { linea: string; ramal: string; cantidad: number }[];
  porMes: { mes: string; cantidad: number }[];
};

/** Técnico 2.1.1.1 y 2.1.1.9: las dos clases de suceso. */
const CLASES: readonly { id: Clase; nombre: string }[] = [
  { id: "accidente", nombre: "Accidente" },
  { id: "incidente", nombre: "Incidente" },
];

/** Un período más largo daría una serie mensual sin sentido para un tablero; diez años cubren cualquier comparación. */
export const MESES_MAXIMOS_DEL_PERIODO = 120;

const periodoInvalido = (mensaje: string) =>
  new ErrorDeDominio({
    codigo: "periodo-invalido",
    titulo: "Período inválido",
    errores: [{ campo: "hasta", mensaje }],
  });

/** Los meses `AAAA-MM` que toca el período, en orden. Rechaza un período al revés o de más de diez años. */
export function mesesDelPeriodo(periodo: Periodo): string[] {
  if (periodo.desde > periodo.hasta) throw periodoInvalido("No puede ser anterior a desde");
  let anio = Number(periodo.desde.slice(0, 4));
  let mes = Number(periodo.desde.slice(5, 7));
  const ultimo = periodo.hasta.slice(0, 7);
  const meses: string[] = [];
  for (;;) {
    const actual = `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}`;
    meses.push(actual);
    if (meses.length > MESES_MAXIMOS_DEL_PERIODO) {
      throw periodoInvalido(`El período no puede pasar de ${MESES_MAXIMOS_DEL_PERIODO} meses`);
    }
    if (actual >= ultimo) return meses;
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
}

/** Por código de carácter, sin la colación del entorno: el mismo resultado en cualquier máquina. */
const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function sumar<K>(mapa: Map<K, number>, clave: K, cantidad: number) {
  mapa.set(clave, (mapa.get(clave) ?? 0) + cantidad);
}

/** Los indicadores del período con los conteos de la consulta, ya filtrados por el alcance de quien consulta. */
export function indicadoresDeSucesos(filas: readonly FilaDeIndicadores[], periodo: Periodo): IndicadoresDeSucesos {
  const meses = mesesDelPeriodo(periodo);
  const clases = new Map<string, number>();
  const categorias = new Map<string, number>();
  const tipologias = new Map<string, number>();
  const gravedades = new Map<string, number>();
  const lineas = new Map<string, number>();
  const ramales = new Map<string, number>();
  const porMes = new Map<string, number>();
  let total = 0;
  for (const f of filas) {
    const n = Number(f.cantidad);
    total += n;
    sumar(clases, f.clase, n);
    sumar(categorias, f.categoria, n);
    sumar(tipologias, `${f.categoria}|${f.subtipo ?? ""}`, n);
    sumar(gravedades, f.gravedad, n);
    sumar(lineas, f.linea, n);
    sumar(ramales, `${f.linea}|${f.ramal}`, n);
    sumar(porMes, f.mes, n);
  }

  const porTipologia: IndicadoresDeSucesos["porTipologia"] = [];
  for (const c of CATEGORIAS) {
    // Primero la categoría sin subtipo, después cada subtipo en el orden del catálogo, después los desconocidos.
    const conocidos = ["", ...c.subtipos.map((s) => s.id)];
    const propios = [...tipologias.keys()]
      .filter((k) => k.startsWith(`${c.id}|`))
      .map((k) => k.slice(c.id.length + 1))
      .sort((a, b) => {
        const ia = conocidos.indexOf(a);
        const ib = conocidos.indexOf(b);
        if (ia !== ib) return (ia < 0 ? conocidos.length : ia) - (ib < 0 ? conocidos.length : ib);
        return comparar(a, b);
      });
    for (const subtipo of propios) {
      porTipologia.push({
        categoria: c.id,
        subtipo: subtipo || null,
        nombre: nombreDeTipologia(c.id, subtipo || null),
        cantidad: tipologias.get(`${c.id}|${subtipo}`) ?? 0,
      });
    }
  }

  return {
    total,
    porClase: CLASES.map((c) => ({ ...c, cantidad: clases.get(c.id) ?? 0 })),
    porCategoria: CATEGORIAS.map((c) => ({
      id: c.id,
      clase: c.clase,
      nombre: c.nombre,
      cantidad: categorias.get(c.id) ?? 0,
    })),
    porTipologia,
    porGravedad: GRAVEDADES.map((g) => ({ id: g.id, nombre: g.nombre, cantidad: gravedades.get(g.id) ?? 0 })),
    porLinea: [...lineas.entries()]
      .sort(([a], [b]) => comparar(a, b))
      .map(([linea, cantidad]) => ({ linea, cantidad })),
    porRamal: [...ramales.entries()]
      .sort(([a], [b]) => comparar(a, b))
      .map(([clave, cantidad]) => {
        const [linea = "", ramal = ""] = clave.split("|");
        return { linea, ramal, cantidad };
      }),
    porMes: meses.map((mes) => ({ mes, cantidad: porMes.get(mes) ?? 0 })),
  };
}
