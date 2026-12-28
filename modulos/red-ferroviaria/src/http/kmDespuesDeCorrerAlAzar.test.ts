// Correr un tramo y después partir, corregir, cargar o importar da lo mismo, todos los días y en todas las capas, que hacerlo
// antes y después correrlo (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Cada caso son dos ramales iguales, uno por
// orden. Los km de cada orden los calcula el test por su cuenta, desde el punto de la vía, sin `src/dominio`.
//
// Si la corrección le llegaría a otra versión y en el medio se invirtió un tramo, tiene que rechazarse (422) sin guardar nada,
// y siguiendo los pasos que dice el mensaje cambia solo la versión que se corrige.
//
// Los casos salen de una semilla fija: son siempre los mismos.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HOY, importacion } from "./entorno.test-utils.ts";
import {
  ACTO,
  ANEXO_III,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  motivo,
  PARTE,
  RECIBIDA,
  SEGMENTOS,
  VALORES,
} from "./entornoDeNumeraciones.test-utils.ts";

const SEMILLA = 517;
const CASOS_POR_OPERACION = 8;
const CAMBIOS = ["2026-05-01", "2026-06-01"];
const DIAS = [
  DESDE,
  "2026-02-01",
  "2026-03-01",
  "2026-04-30",
  "2026-05-01",
  "2026-05-20",
  "2026-05-31",
  "2026-06-01",
  HOY,
];
const CAPAS = Object.keys(VALORES) as Capa[];
const mal = { caso: "mal-cargado", motivo };

/** Números al azar repetibles (mulberry32). */
function crearAzar(semilla: number) {
  let estado = semilla;
  const siguiente = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** Entero entre los dos, con los dos. */
  const entre = (a: number, b: number) => a + Math.floor(siguiente() * (b - a + 1));
  return {
    entre,
    si: () => siguiente() < 0.5,
    uno: <T>(de: readonly T[]) => de[entre(0, de.length - 1)] as T,
  };
}
type Azar = ReturnType<typeof crearAzar>;

type Extremos = readonly [desde: number, hasta: number];
/** Desde qué día rigen unas progresivas de un tramo. */
type Rige = { desde: string; km: Extremos };
/** Un punto de la vía: metros desde donde empieza el tramo en el listado. No cambia al correrlo. */
type Punto = { tramo: number; m: number };
type Mudanza = { tramo: number; km: Extremos; dia: string };
/** Las que invierten un tramo, según cómo iba hasta ahí. */
const lasQueInvierten = (tramos: readonly Extremos[], mudanzas: readonly Mudanza[]) =>
  mudanzas.filter((m, i) => {
    const antes = mudanzas.slice(0, i).findLast((x) => x.tramo === m.tramo)?.km ?? (tramos[m.tramo] as Extremos);
    return antes[0] < antes[1] !== m.km[0] < m.km[1];
  });

/** Cuántos metros de vía tiene cada tramo. */
const LARGO = 10_000;

/** El km de un punto en unas progresivas: se cuenta desde el km donde empieza el tramo. */
const kmDe = ([desde, hasta]: Extremos, m: number) => (desde * 1000 + (hasta > desde ? m : -m)) / 1000;

type Caso = {
  tramos: Extremos[];
  mudanzas: Mudanza[];
  /** El segmento que ya está cargado, en las cuatro capas. */
  previo: { de: Punto; a: Punto; alReves: boolean; vigenteDesde: string } | null;
  capa: Capa;
};

function armarCaso(azar: Azar, operacion: Operacion): Caso {
  const cruza = operacion.cruza && azar.si();
  const hueco = cruza ? 0 : azar.uno([0, 2]);
  const tramos = [
    [10, 20],
    [20 + hueco, 30 + hueco],
  ].map(([a, b]) => (azar.si() ? [b, a] : [a, b]) as Extremos);
  const actuales = [...tramos];
  const mudanzas = CAMBIOS.slice(0, azar.entre(1, 2)).map((dia): Mudanza => {
    const tramo = azar.entre(0, 1);
    const antes = actuales[tramo] as Extremos;
    const otro = actuales[1 - tramo] as Extremos;
    for (;;) {
      // En el lugar (invertido), encimado con el de antes, o lejos.
      const lo = azar.uno([Math.min(...antes), Math.min(...antes) + azar.entre(-6, 6), azar.entre(1, 60)]);
      const km: Extremos = azar.si() ? [lo, lo + 10] : [lo + 10, lo];
      const seEncima = lo < Math.max(...otro) && Math.min(...otro) < lo + 10;
      if (lo < 1 || seEncima || (km[0] === antes[0] && km[1] === antes[1])) continue;
      actuales[tramo] = km;
      return { tramo, km, dia };
    }
  });
  const tramo = azar.entre(0, 1);
  const enElBorde = (t: number, lado: "bajo" | "alto") => {
    const [desde, hasta] = tramos[t] as Extremos;
    return (lado === "bajo") === desde < hasta ? 0 : LARGO;
  };
  const puntos: [Punto, Punto] = cruza
    ? [
        { tramo: 0, m: Math.abs(enElBorde(0, "alto") - azar.entre(3000, 8000)) },
        { tramo: 1, m: Math.abs(enElBorde(1, "bajo") - azar.entre(3000, 8000)) },
      ]
    : [
        { tramo, m: azar.uno([0, azar.entre(1, 3000)]) },
        { tramo, m: azar.uno([LARGO, azar.entre(7000, 9999)]) },
      ];
  return {
    tramos,
    mudanzas,
    previo: {
      de: puntos[0],
      a: puntos[1],
      alReves: azar.si(),
      vigenteDesde: operacion.empieza ? azar.uno(operacion.empieza) : DESDE,
    },
    capa: azar.uno(CAPAS),
  };
}

let e: EntornoDeNumeraciones;
/** Uno de los dos ramales del caso, con las progresivas que tuvo hasta ahora. */
class Ramal {
  readonly historia: Rige[][];
  constructor(
    readonly id: string,
    readonly caso: Caso,
  ) {
    this.historia = caso.tramos.map((km) => [{ desde: DESDE, km }]);
  }
  /** El número que tiene ese punto ese día, con lo que se sabe hasta ahora. */
  km({ tramo, m }: Punto, dia: string): number {
    const rige = (this.historia[tramo] as Rige[]).findLast((r) => r.desde <= dia) as Rige;
    return kmDe(rige.km, m);
  }
  /** Los km de un segmento, en el orden en que se cargan. */
  extremos({ de, a, alReves }: { de: Punto; a: Punto; alReves: boolean }, dia: string) {
    const [x, y] = [this.km(de, dia), this.km(a, dia)].sort((p, q) => p - q) as [number, number];
    return (alReves ? [y, x] : [x, y]) as [number, number];
  }
  async correr() {
    for (const { tramo, km, dia } of this.caso.mudanzas) {
      const [desde, hasta] = this.caso.tramos[tramo] as Extremos;
      await e.correr(this.id, `${desde} a ${hasta}`, km, dia);
      this.historia[tramo]?.push({ desde: dia, km });
    }
  }
  /** El segmento que tiene ese punto adentro, y no en el borde. */
  en = (capa: string, p: Punto, dia: string) => e.en(this.id, capa, this.km(p, dia), dia);
}

type Operacion = {
  nombre: string;
  /** Si el segmento puede ser de los dos tramos. */
  cruza?: boolean;
  /** En qué días puede empezar el segmento que ya está. */
  empieza?: string[];
  /** Si el segmento no está cargado: lo carga la operación. */
  sinPrevio?: boolean;
  /** Elige lo que se va a hacer, igual para los dos ramales. */
  elegir: (
    azar: Azar,
    caso: Caso,
  ) => Hacer & {
    /** Lo que se hace en los dos ramales antes de empezar, si hace falta algo más que el segmento cargado. */
    preparar?: Hacer;
    /** Si no se puede de una vez, después de correr: lo que se pide y cómo queda cada día siguiendo los pasos. */
    impedida?: {
      capa: Capa;
      pedido: (r: Ramal) => Promise<object>;
      queda: (dia: string) => { de: Punto; a: Punto };
    } | null;
  };
};
/** Si, después de correr, `corregidos` son puntos donde termina la de antes y se invirtió uno de los tramos de las dos. */
const seImpide = (caso: Caso, corregidos: readonly Punto[], deAntes: readonly Punto[], vaA: readonly Punto[]) =>
  corregidos.some((p) => deAntes.some((q) => mismoPunto(p, q))) &&
  lasQueInvierten(caso.tramos, caso.mudanzas).some((m) =>
    [...corregidos, ...deAntes, ...vaA].some((p) => p.tramo === m.tramo),
  );
const mismoPunto = (p: Punto, q: Punto) => p.tramo === q.tramo && p.m === q.m;
type Hacer = (r: Ramal, i: number) => Promise<void>;
type Previo = NonNullable<Caso["previo"]>;
const previoDe = (caso: Caso) => caso.previo as Previo;

/** Un punto en el medio del segmento: en un solo tramo, entre los dos extremos; si cruza, cerca del borde. */
const adentro = (azar: Azar, caso: Caso): Punto => {
  const { de, a } = previoDe(caso);
  if (de.tramo === a.tramo) return { tramo: de.tramo, m: azar.entre(3500, 6500) };
  const elegido = azar.uno([de, a]);
  // Hacia el borde donde se juntan los dos tramos.
  const haciaElBorde = bordeDe(caso, elegido.tramo).m === 0 ? -1 : 1;
  return { tramo: elegido.tramo, m: elegido.m + haciaElBorde * azar.entre(1, 900) };
};

/** Mueve el extremo `a` de un segmento de un solo tramo a otro punto; dice qué dato se corrige y con qué km. */
async function moverExtremo(r: Ramal, caso: Caso, aDonde: Punto, dia: string, pedido: object) {
  const { a } = previoDe(caso);
  const s = await r.en(caso.capa, { tramo: a.tramo, m: 5000 }, dia);
  const campo = s.kmDesde === r.km(a, dia) ? "kmDesde" : "kmHasta";
  expect(s[campo], `${r.id}: el extremo que se corrige`).toBe(r.km(a, dia));
  await e.escribir(CORRIGE, { versionId: s.versionId, ...pedido, ...ACTO, [campo]: r.km(aDonde, dia) });
}

/** Otro lugar para ese extremo: más corto o más largo, en el mismo tramo. */
const otroExtremo = (azar: Azar, caso: Caso): Punto => {
  const { a } = previoDe(caso);
  for (;;) {
    const m = azar.uno([LARGO, azar.entre(5500, 9999)]);
    if (m !== a.m) return { tramo: a.tramo, m };
  }
};

const OPERACIONES: Operacion[] = [
  {
    nombre: "partir y cargar la recibida de una parte",
    cruza: true,
    elegir: (azar, caso) => {
      const corte = adentro(azar, caso);
      const { de, a } = previoDe(caso);
      const deUnTramo = de.tramo === a.tramo;
      return async (r) => {
        const s = await r.en("clase", { ...corte, m: corte.m + 0.5 }, HOY);
        await e.escribir(PARTE, { versionId: s.versionId, km: r.km(corte, HOY), motivo });
        // Si el segmento era de dos tramos, correr uno ya lo partió: la parte no es la misma en los dos órdenes.
        if (!deUnTramo) return;
        for (const [lado, recibida] of [
          [-0.5, "I"],
          [0.5, "II"],
        ] as const) {
          const parte = await r.en("clase", { ...corte, m: corte.m + lado }, HOY);
          await e.escribir(RECIBIDA, { versionId: parte.versionId, recibida, fundamento: "Relevamiento conjunto" });
        }
      };
    },
  },
  {
    nombre: "corregir un extremo mal cargado",
    empieza: [DESDE, "2026-02-01", "2026-06-10"],
    elegir: (azar, caso) => {
      const aDonde = otroExtremo(azar, caso);
      return (r) => moverExtremo(r, caso, aDonde, HOY, mal);
    },
  },
  {
    nombre: "cambiar un extremo desde un día",
    elegir: (azar, caso) => {
      const aDonde = otroExtremo(azar, caso);
      const vigenteDesde = azar.uno(["2026-03-01", "2026-05-20", "2026-06-10"]);
      return (r) => moverExtremo(r, caso, aDonde, vigenteDesde, { caso: "cambio", vigenteDesde, motivo });
    },
  },
  {
    nombre: "corregir el inicio",
    empieza: ["2026-02-01", "2026-05-20", "2026-06-10"],
    elegir: (azar, caso) => {
      const inicio = azar.uno([DESDE, "2026-03-01", "2026-05-10", "2026-06-05"]);
      return async (r) => {
        const s = await r.en(caso.capa, { tramo: previoDe(caso).de.tramo, m: 5000 }, HOY);
        await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, ...ACTO, inicio });
      };
    },
  },
  {
    nombre: "cargar un segmento",
    cruza: true,
    sinPrevio: true,
    empieza: [DESDE, "2026-02-01", "2026-05-20", "2026-06-10"],
    elegir: (_azar, caso) => async (r) => {
      const { vigenteDesde, ...que } = previoDe(caso);
      const cuerpo = (km: [number, number]) => e.alta(r.id, caso.capa, km, { vigenteDesde });
      const [p, q] = [que.de, que.a];
      const partes = [
        { ...que, a: p.tramo === q.tramo ? q : bordeDe(caso, 0) },
        ...(p.tramo === q.tramo ? [] : [{ ...que, de: bordeDe(caso, 1) }]),
      ];
      if (partes.length === 1 || vaSeguido(r, partes, vigenteDesde)) {
        await e.escribir(SEGMENTOS, cuerpo(r.extremos(que, vigenteDesde)));
        return;
      }
      // Si el día en que empieza ya van separados, ni siquiera se puede pedir junto.
      if (seguidoEseDia(r, partes, vigenteDesde))
        await e.rechazar(422, SEGMENTOS, cuerpo(r.extremos(que, vigenteDesde)));
      for (const parte of partes) await e.escribir(SEGMENTOS, cuerpo(r.extremos(parte, vigenteDesde)));
    },
  },
  {
    nombre: "importar una fila del anexo III",
    cruza: true,
    sinPrevio: true,
    elegir: (_azar, caso) => async (r, i) => {
      const { vigenteDesde: _vigenteDesde, ...que } = previoDe(caso);
      const [a, b] = r.extremos(que, DESDE);
      const texto = (km: number) => km.toFixed(3).replace(".", ",");
      const respuesta = await e.escribir(
        ANEXO_III,
        importacion(
          "urquiza",
          `urquiza-anexo3-${i}.csv`,
          [
            "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
            `528;${i};${r.id};A – B;;${texto(a)};${texto(b)};${texto(Math.abs(b - a))};20;30;II;ML;III`,
            "",
          ].join("\n"),
        ),
      );
      expect(respuesta.nuevos, JSON.stringify(respuesta)).toBeGreaterThanOrEqual(4);
    },
  },
];

/** Hasta marzo el segmento cruzaba al otro tramo; desde ahí termina en el suyo. Se corrige uno de sus dos extremos. */
const EXTREMO_QUE_CRUZABA: Operacion = {
  nombre: "corregir un extremo de un segmento que antes llegaba a otro tramo",
  cruza: true,
  sinPrevio: true,
  elegir: (azar, caso) => {
    const { de, a, alReves } = previoDe(caso);
    // El que sigue igual lo comparten las dos versiones; el que cambió, no.
    const [comun, cambiado] = azar.si() ? [de, a] : [a, de];
    const { tramo, m: borde } = bordeDe(caso, comun.tramo);
    /** A esos metros del borde con el otro tramo. */
    const aDistancia = (metros: number): Punto => ({ tramo, m: Math.abs(borde - metros) });
    const nuevo = aDistancia(azar.uno([0, azar.entre(500, 1500)]));
    const corrigeElComun = azar.si();
    const corregido = aDistancia(corrigeElComun ? azar.uno([LARGO, azar.entre(8001, 9999)]) : azar.entre(1501, 1900));
    const acortado = aDistancia(azar.entre(2600, 2999));
    const aDonde = corrigeElComun && azar.si() ? acortado : corregido;
    const loPedido = async (r: Ramal, dia: string, desde: Punto, hasta: Punto, donde: Punto, pedido: object) => {
      const s = await r.en(caso.capa, donde, dia);
      const campo = s.kmDesde === r.km(desde, dia) ? "kmDesde" : "kmHasta";
      expect(s[campo], `${r.id}: el extremo que se corrige`).toBe(r.km(desde, dia));
      return { versionId: s.versionId, ...pedido, ...ACTO, [campo]: r.km(hasta, dia) };
    };
    const mover = async (...que: Parameters<typeof loPedido>) => e.escribir(CORRIGE, await loPedido(...que));
    const enElMedio = aDistancia(2500);
    const preparar = async (r: Ramal) => {
      await e.escribir(SEGMENTOS, e.alta(r.id, caso.capa, r.extremos({ de, a, alReves }, DESDE)));
      const cambio = { caso: "cambio", vigenteDesde: "2026-03-01", motivo };
      await mover(r, DESDE, cambiado, nuevo, enElMedio, cambio);
    };
    const seCorrige = corrigeElComun ? comun : nuevo;
    const hacer = (r: Ramal) => mover(r, HOY, seCorrige, aDonde, enElMedio, mal);
    const sigue = corrigeElComun ? nuevo : comun;
    const impedida = seImpide(caso, [seCorrige], [de, a], [aDonde, sigue])
      ? {
          capa: caso.capa,
          pedido: (r: Ramal) => loPedido(r, HOY, seCorrige, aDonde, enElMedio, mal),
          queda: (dia: string) => (dia < "2026-03-01" ? { de, a } : { de: aDonde, a: sigue }),
        }
      : null;
    return Object.assign(hacer, { preparar, impedida });
  },
};

/** Desde marzo tiene otros km, u otra velocidad; hoy se corrigen los dos extremos a la vez, en su tramo o en el otro. */
const LOS_DOS_EXTREMOS: Operacion = {
  nombre: "corregir los dos extremos a la vez, con una versión de antes que comparte uno, los dos o ninguno",
  sinPrevio: true,
  elegir: (azar, caso) => {
    const { tramo } = previoDe(caso).de;
    const en = (m: number, t = tramo): Punto => ({ tramo: t, m });
    type Puntas = { de: Punto; a: Punto };
    const comparte = azar.uno(["de", "a", "los dos", "ninguno"] as const);
    // El extremo que no se comparte queda siempre más allá de los km corregidos: si no, a la de antes no le queda vía.
    const enero: Puntas = {
      de: en(comparte === "de" || comparte === "los dos" ? azar.uno([0, 3000]) : azar.entre(0, 1000)),
      a: en(comparte === "a" || comparte === "los dos" ? azar.uno([7000, LARGO]) : azar.entre(9000, LARGO)),
    };
    const marzo: Puntas = {
      de: comparte === "de" || comparte === "los dos" ? enero.de : en(azar.entre(1500, 3500)),
      a: comparte === "a" || comparte === "los dos" ? enero.a : en(azar.entre(6500, 8500)),
    };
    // A veces los pedidos no tocan a los leídos: es donde se confundía qué se saca y qué se suma.
    const alOtro = (comparte === "los dos" || comparte === "ninguno") && azar.si();
    const lejos = alOtro ? 1 - tramo : tramo;
    const pedido: Puntas =
      comparte === "de"
        ? { de: en(azar.si() ? azar.entre(3600, 8600) : 8600), a: en(azar.entre(8700, 8900)) }
        : comparte === "a"
          ? { de: en(azar.entre(1100, 1300)), a: en(azar.si() ? azar.entre(1400, 6400) : 1400) }
          : {
              de: en(azar.uno([0, azar.entre(100, 4000)]), lejos),
              a: en(azar.uno([LARGO, azar.entre(5000, 9900)]), lejos),
            };
    const loPedido = async (r: Ramal, dia: string, era: Puntas, va: Puntas, mas: object) => {
      const s = await r.en("velocidad", en((era.de.m + era.a.m) / 2), dia);
      const derecho = s.kmDesde === r.km(era.de, dia);
      expect([s.kmDesde, s.kmHasta].sort(), r.id).toEqual([r.km(era.de, dia), r.km(era.a, dia)].sort());
      const [kmDesde, kmHasta] = (derecho ? [va.de, va.a] : [va.a, va.de]).map((p) => r.km(p, dia));
      return { versionId: s.versionId, kmDesde, kmHasta, motivo, ...ACTO, ...mas };
    };
    const mover = async (...que: Parameters<typeof loPedido>) => e.escribir(CORRIGE, await loPedido(...que));
    const { alReves } = previoDe(caso);
    const preparar = async (r: Ramal) => {
      await e.escribir(SEGMENTOS, e.alta(r.id, "velocidad", r.extremos({ ...enero, alReves }, DESDE)));
      const vigenteDesde = "2026-03-01";
      await mover(r, vigenteDesde, enero, marzo, { caso: "cambio", vigenteDesde, valor: { kmPorHora: 25 } });
    };
    /** Cómo tiene que quedar la de antes: solo se le mueve lo que comparte. */
    const queda: Puntas = {
      de: comparte === "de" || comparte === "los dos" ? pedido.de : enero.de,
      a: comparte === "a" || comparte === "los dos" ? pedido.a : enero.a,
    };
    const hacer = async (r: Ramal) => {
      await mover(r, HOY, marzo, pedido, mal);
      // Los dos órdenes podrían equivocarse igual.
      const [[desde, hasta] = []] = await e.dice(r.id, "velocidad", DESDE);
      expect([desde, hasta], `${r.id}: comparte ${comparte}`).toEqual(r.extremos({ ...queda, alReves: false }, DESDE));
    };
    const seCorrigen = (["de", "a"] as const).filter((x) => !mismoPunto(marzo[x], pedido[x])).map((x) => marzo[x]);
    const impedida = seImpide(caso, seCorrigen, [enero.de, enero.a], [pedido.de])
      ? {
          capa: "velocidad" as const,
          pedido: (r: Ramal) => loPedido(r, HOY, marzo, pedido, mal),
          queda: (dia: string) => (dia < "2026-03-01" ? enero : pedido),
        }
      : null;
    return Object.assign(hacer, { preparar, impedida });
  },
};

/** El borde donde se juntan los dos tramos del listado, visto desde uno de los dos. */
const bordeDe = (caso: Caso, tramo: number): Punto => {
  const [desde, hasta] = caso.tramos[tramo] as Extremos;
  return { tramo, m: (tramo === 0) === desde < hasta ? LARGO : 0 };
};
type Tira = { de: Punto; a: Punto; alReves: boolean };
/** Si las dos partes se tocan por ese borde ese día, sin nada en el medio. */
const seguidoEseDia = (r: Ramal, [una, otra]: Tira[], dia: string) => {
  if (!una || !otra) return true;
  const [a, b] = [r.extremos({ ...una, alReves: false }, dia), r.extremos({ ...otra, alReves: false }, dia)];
  return a[1] === b[0] || b[1] === a[0];
};
const vaSeguido = (r: Ramal, partes: Tira[], desde: string) =>
  [desde, ...CAMBIOS.filter((d) => d > desde)].every((dia) => seguidoEseDia(r, partes, dia));

/** Lo que dice cada capa ese día, juntando lo que está a continuación y dice lo mismo. */
async function loQueSeLee(ramal: string, dia: string) {
  const tiras: { capa: string; via: string; desde: number; hasta: number; valor: string }[] = [];
  const leidos = (await e.segmentos(ramal, dia))
    .map((s) => ({
      capa: s.capa as string,
      via: s.via as string,
      desde: Math.min(s.kmDesde, s.kmHasta),
      hasta: Math.max(s.kmDesde, s.kmHasta),
      valor: JSON.stringify(s.valor),
    }))
    .sort((a, b) => (a.capa === b.capa ? a.desde - b.desde : a.capa < b.capa ? -1 : 1));
  for (const s of leidos) {
    const ultima = tiras.at(-1);
    if (ultima?.capa === s.capa && ultima.valor === s.valor && ultima.hasta === s.desde) ultima.hasta = s.hasta;
    else tiras.push(s);
  }
  return tiras;
}

const azar = crearAzar(SEMILLA);
/** Con su propia semilla: los casos de las demás operaciones no cambian. */
const azarDelQueCruzaba = crearAzar(SEMILLA + 1);
function armarElQueCruzaba() {
  for (;;) {
    const caso = armarCaso(azarDelQueCruzaba, EXTREMO_QUE_CRUZABA);
    if (previoDe(caso).de.tramo !== previoDe(caso).a.tramo) return caso;
  }
}
const azarDeLosDos = crearAzar(SEMILLA + 2);
const casos = [
  ...OPERACIONES.flatMap((operacion) =>
    Array.from({ length: CASOS_POR_OPERACION }, () => {
      const caso = armarCaso(azar, operacion);
      return { operacion, caso, hacer: operacion.elegir(azar, caso) };
    }),
  ),
  ...Array.from({ length: CASOS_POR_OPERACION }, () => {
    const caso = armarElQueCruzaba();
    const operacion = EXTREMO_QUE_CRUZABA;
    return { operacion, caso, hacer: operacion.elegir(azarDelQueCruzaba, caso) };
  }),
  ...Array.from({ length: 2 * CASOS_POR_OPERACION }, () => {
    const caso = armarCaso(azarDeLosDos, LOS_DOS_EXTREMOS);
    return { operacion: LOS_DOS_EXTREMOS, caso, hacer: LOS_DOS_EXTREMOS.elegir(azarDeLosDos, caso) };
  }),
].map((c, i) => ({ ...c, i: i + 1 }));

/** Un punto por su distancia al km menor del tramo en el listado, para que los dos tramos crezcan para el mismo lado. */
type Lugar = { tramo: number; x: number };
/** Lo que tiene que decir el segmento desde un día, hasta la que sigue. */
type Version = { desde: string; de: Lugar; a: Lugar; kmPorHora: number };
type Paso =
  | { que: "correr"; mudanza: Mudanza }
  | { que: "corregir"; dia: string; desde: string | null; va: Omit<Version, "desde">; seRechaza: SeRechaza };
/**
 * `puede`: desde el día en que vale no se invirtió nada, pero sí antes, y las dos se tocan. Una de tramo entero conserva los km
 * al invertirse, así que pueden haber quedado para lados opuestos: se guarda en las dos, o se rechaza y va en una.
 */
type SeRechaza = "si" | "no" | "puede";
/** Cada paso con las versiones que deja si se guarda y si se rechaza; sigue desde las que quedaron. */
type Pasos = Generator<{ paso: Paso; siSeGuarda: Version[]; siSeRechaza: Version[] }, void, Version[]>;
type Historia = { tramos: Extremos[]; inicio: Version; pasos: () => Pasos };

const CORRIDAS = ["2026-04-20", "2026-05-01", "2026-06-01"];
const DIAS_DE_LA_HISTORIA = [...DIAS, "2026-04-19", "2026-04-20", "2026-05-10", "2026-06-05"].sort();
const mismoLugar = (p: Lugar, q: Lugar) => p.tramo === q.tramo && p.x === q.x;
const versionDel = (versiones: readonly Version[], dia: string) => versiones.findLastIndex((v) => v.desde <= dia);

/**
 * Cómo tiene que quedar: cada dato que cambia, cambia también en las versiones seguidas que decían lo mismo. Se decide con los
 * puntos de la vía, sin km ni numeraciones. Con `desde`, solo de ese día en adelante.
 */
function corregirLugares(versiones: readonly Version[], dia: string, desde: string | null, va: Omit<Version, "desde">) {
  const quedan = versiones.map((v) => ({ ...v }));
  if (desde !== null)
    quedan.splice(versionDel(quedan, dia) + 1, 0, { ...(quedan[versionDel(quedan, dia)] as Version), desde });
  const i = versionDel(quedan, dia);
  const era = { ...(quedan[i] as Version) };
  const cambia = {
    de: (v: Version) => mismoLugar(v.de, era.de) && Object.assign(v, { de: va.de }),
    a: (v: Version) => mismoLugar(v.a, era.a) && Object.assign(v, { a: va.a }),
    kmPorHora: (v: Version) => v.kmPorHora === era.kmPorHora && Object.assign(v, { kmPorHora: va.kmPorHora }),
  };
  for (const cambiar of Object.values(cambia)) {
    for (let j = i; quedan[j] && cambiar(quedan[j] as Version); j++);
    if (desde === null) for (let j = i - 1; quedan[j] && cambiar(quedan[j] as Version); j--);
  }
  return quedan;
}

/**
 * Si le llegaría a otra versión con una inversión en el medio: desde la que se corrige y para cada lado, mientras terminen en
 * lo que cambia. Con una inversión en el medio cuenta terminar ahí con cualquiera de las dos puntas.
 */
function leLlegaDelOtroLado(
  versiones: readonly Version[],
  [dia, desde, va]: [string, string | null, Omit<Version, "desde">],
  inversiones: readonly Mudanza[],
) {
  const i = versionDel(versiones, dia);
  const era = versiones[i] as Version;
  const hasta = (j: number) => versiones[j + 1]?.desde ?? "9999-12-31";
  return (desde === null ? [-1, 1] : [1]).some((lado) => {
    let cambian = (["de", "a"] as const).filter((x) => !mismoLugar(era[x], va[x]));
    for (let j = i + lado; versiones[j] && cambian.length > 0; j += lado) {
      const otra = versiones[j] as Version;
      const [primera, ultima] = lado === 1 ? [desde ?? era.desde, hasta(j)] : [otra.desde, hasta(i)];
      const enElMedio = inversiones.some(
        (m) =>
          primera < m.dia &&
          m.dia < ultima &&
          [era, otra, va].some((v) => v.de.tramo === m.tramo || v.a.tramo === m.tramo),
      );
      cambian = cambian.filter((x) =>
        enElMedio ? mismoLugar(era[x], otra.de) || mismoLugar(era[x], otra.a) : mismoLugar(era[x], otra[x]),
      );
      if (enElMedio && cambian.length > 0) return true;
    }
    return false;
  });
}

/** Si una de las de al lado se toca con ella alguna vez, y se invirtió un tramo de las dos o de lo que se pide. */
function seToca(
  versiones: readonly Version[],
  [dia, desde, va]: [string, string | null, Omit<Version, "desde">],
  tramos: readonly Extremos[],
  mudanzas: readonly Mudanza[],
) {
  const i = versionDel(versiones, dia);
  const era = versiones[i] as Version;
  const kmEl = ({ tramo, x }: Lugar, hasta: number) => {
    const [a, b] = tramos[tramo] as Extremos;
    const km = mudanzas.slice(0, hasta).findLast((m) => m.tramo === tramo)?.km ?? [a, b];
    return kmDe(km as Extremos, a < b ? x : LARGO - x);
  };
  const seTocan = (p: Lugar, q: Lugar) => [0, 1, 2, 3].some((h) => kmEl(p, h) === kmEl(q, h));
  return [versiones[i + 1], desde === null ? versiones[i - 1] : undefined].some(
    (otra) =>
      otra !== undefined &&
      [era.de, era.a].some((p) => seTocan(p, otra.de) || seTocan(p, otra.a)) &&
      lasQueInvierten(tramos, mudanzas).some((m) => [era, otra, va].some((v) => v.de.tramo === m.tramo)),
  );
}

/** Solo cambia los km de esa versión, desde el primer día o desde `desde`. */
function corregirSoloEsa(versiones: readonly Version[], dia: string, desde: string | null, va: Omit<Version, "desde">) {
  const i = versionDel(versiones, dia);
  const corregida = { ...(versiones[i] as Version), de: va.de, a: va.a };
  const antes = desde === null ? [] : [versiones[i] as Version];
  return [
    ...versiones.slice(0, i),
    ...antes,
    { ...corregida, desde: desde ?? corregida.desde },
    ...versiones.slice(i + 1),
  ];
}

/** Un segmento con varias versiones, y corrimientos y correcciones mezclados: unas se cargan antes de correr, y otras después. */
function armarHistoria(azar: Azar): Historia {
  const tramos = [
    [10, 20],
    [20, 30],
  ].map(([a, b]) => (azar.si() ? [b, a] : [a, b]) as Extremos);
  const actuales = [...tramos];
  const correr = (dia: string): Mudanza => {
    for (;;) {
      const tramo = azar.entre(0, 1);
      const antes = actuales[tramo] as Extremos;
      const otro = actuales[1 - tramo] as Extremos;
      // Invertido en el lugar, del otro lado del otro tramo, o lejos.
      const lo = azar.uno([Math.min(...antes), Math.min(...antes), Math.max(...otro), azar.entre(1, 60)]);
      const km: Extremos = azar.si() ? [lo, lo + 10] : [lo + 10, lo];
      const seEncima = lo < Math.max(...otro) && Math.min(...otro) < lo + 10;
      if (seEncima || (km[0] === antes[0] && km[1] === antes[1])) continue;
      actuales[tramo] = km;
      return { tramo, km, dia };
    }
  };
  /** Con estos, el segmento es seguido el tramo entero o queda justo en el medio: invertirlo no le cambia los km. */
  const de = () => azar.uno([0, 0, 2000, 3000]);
  const a = () => azar.uno([LARGO, LARGO, 8000, 7000]);
  const tramo = azar.entre(0, 1);
  const inicio: Version = { desde: DESDE, de: { tramo, x: de() }, a: { tramo, x: a() }, kmPorHora: 30 };
  let versiones = [inicio];
  const mudanzas: Mudanza[] = [];
  const corregir = () => {
    for (;;) {
      const dia = azar.uno(DIAS_DE_LA_HISTORIA);
      const desde = azar.si() ? dia : null;
      // El primer día de una versión no hay un valor de antes: eso no es un cambio.
      if (desde !== null && versiones.some((v) => v.desde === desde)) continue;
      const era = versiones[versionDel(versiones, dia)] as Version;
      const suyo = azar.entre(0, 3) === 0 ? 1 - era.de.tramo : era.de.tramo;
      const cuales = azar.entre(0, 2);
      const va = {
        de: cuales === 1 ? era.de : { tramo: suyo, x: de() },
        a: cuales === 2 ? era.a : { tramo: suyo, x: a() },
        kmPorHora: azar.uno([era.kmPorHora, 20, 25, 30]),
      };
      const suKm = !mismoLugar(va.de, era.de) || !mismoLugar(va.a, era.a);
      const seRechaza: SeRechaza = leLlegaDelOtroLado(versiones, [dia, desde, va], lasQueInvierten(tramos, mudanzas))
        ? "si"
        : suKm && seToca(versiones, [dia, desde, va], tramos, mudanzas)
          ? "puede"
          : "no";
      const quedan = corregirLugares(versiones, dia, desde, va);
      const cambiaAlgo = suKm || va.kmPorHora !== era.kmPorHora;
      // Una parte en cada tramo puede quedar separada al correr: eso tiene sus propios casos.
      if (!cambiaAlgo || quedan.some((v) => v.de.tramo !== v.a.tramo)) continue;
      const siSeRechaza = corregirSoloEsa(versiones, dia, desde, va);
      return { paso: { que: "corregir" as const, dia, desde, va, seRechaza }, siSeGuarda: quedan, siSeRechaza };
    }
  };
  function* pasos(): Pasos {
    const corridas = CORRIDAS.slice(azar.entre(0, 1));
    for (let van = 0; corridas.length > 0 || van < 7; van++) {
      const dia = azar.entre(0, 2) === 0 || van >= 7 ? corridas.shift() : undefined;
      if (dia) {
        const mudanza = correr(dia);
        mudanzas.push(mudanza);
        versiones = yield { paso: { que: "correr", mudanza }, siSeGuarda: versiones, siSeRechaza: versiones };
      } else versiones = yield corregir();
    }
    yield corregir();
  }
  return { tramos, inicio, pasos };
}
const historias = Array.from({ length: 5 * CASOS_POR_OPERACION }, (_, i) => ({
  ramal: `historia-${i + 1}`,
  ...armarHistoria(crearAzar(SEMILLA + 3 + i)),
}));

beforeAll(async () => {
  e = await crearEntornoDeNumeraciones({
    ...Object.fromEntries(
      casos.flatMap(({ caso, i }) => [
        [`correr-antes-${i}`, caso.tramos],
        [`correr-al-final-${i}`, caso.tramos],
      ]),
    ),
    ...Object.fromEntries(historias.map(({ ramal, tramos }) => [ramal, tramos])),
  });
});
afterAll(() => e?.cerrar());

describe.each([...OPERACIONES, EXTREMO_QUE_CRUZABA, LOS_DOS_EXTREMOS].map((o) => [o.nombre, o] as const))(
  "%s",
  (_nombre, operacion) => {
    it.each(casos.filter((c) => c.operacion === operacion).map((c) => [c.i, c] as const))(
      "REQ-RED-003 y REQ-RED-008 a REQ-RED-011: caso %i, correr y después hacerlo da lo mismo que al revés, o se rechaza y dice cómo",
      async (i, { caso, hacer }) => {
        const contexto = JSON.stringify(caso);
        const [antes, despues] = [new Ramal(`correr-antes-${i}`, caso), new Ramal(`correr-al-final-${i}`, caso)];
        for (const r of [antes, despues]) {
          await hacer.preparar?.(r, i);
          if (operacion.sinPrevio) continue;
          const { vigenteDesde, ...que } = previoDe(caso);
          for (const capa of CAPAS) {
            await e.escribir(SEGMENTOS, e.alta(r.id, capa, r.extremos(que, DESDE), { vigenteDesde }));
          }
        }
        await antes.correr();
        const { impedida } = hacer;
        if (impedida) {
          const { capa, pedido, queda } = impedida;
          await e.rechazarYSeguir(antes.id, capa, HOY, await pedido(antes));
          for (const dia of DIAS) {
            const km = (await e.dice(antes.id, capa, dia)).map(([a, b]) => [a, b]);
            expect(km, `${dia} ${contexto}`).toEqual([antes.extremos({ ...queda(dia), alReves: false }, dia)]);
          }
          await e.sinNadaSuelto(antes.id);
          return;
        }
        await hacer(antes, 2 * i);
        await hacer(despues, 2 * i + 1);
        await despues.correr();
        const leer = (r: Ramal) => Promise.all(DIAS.map((dia) => loQueSeLee(r.id, dia)));
        const [leido, esperado] = [await leer(antes), await leer(despues)];
        let leidos = 0;
        for (const [d, dia] of DIAS.entries()) {
          leidos += esperado[d]?.length ?? 0;
          expect(leido[d], `${dia} ${contexto}`).toEqual(esperado[d]);
        }
        expect(leidos, contexto).toBeGreaterThan(0);
        await Promise.all([antes, despues].map((r) => e.sinNadaSuelto(r.id)));
      },
    );
  },
);

/** Si se rechazó cada corrección de las historias. */
const correcciones: boolean[] = [];
describe("un segmento con una historia cualquiera", () => {
  it.each(historias.map((h) => [h.ramal, h] as const))(
    "REQ-RED-003 y REQ-RED-008 a REQ-RED-011: %s, cada corrección llega a los días que terminaban en el mismo punto de la vía, o se rechaza y dice cómo",
    async (ramal, { tramos, inicio, pasos }) => {
      const r = new Ramal(ramal, { tramos, mudanzas: [], previo: null, capa: "velocidad" });
      const punto = ({ tramo, x }: Lugar): Punto => {
        const [desde, hasta] = tramos[tramo] as Extremos;
        return { tramo, m: desde < hasta ? x : LARGO - x };
      };
      const kmEl = ({ de, a }: Pick<Version, "de" | "a">, dia: string) => [de, a].map((l) => r.km(punto(l), dia));
      const corridas: string[] = [];
      await e.escribir(SEGMENTOS, e.alta(ramal, "velocidad", kmEl(inicio, DESDE) as [number, number]));
      let versiones = [inicio];
      const hechos: Paso[] = [];
      const historia = pasos();
      for (let sigue = historia.next(); !sigue.done; sigue = historia.next(versiones)) {
        const { paso, siSeGuarda, siSeRechaza } = sigue.value;
        hechos.push(paso);
        let quedan = siSeGuarda;
        const contexto = `paso ${hechos.length} de ${JSON.stringify({ tramos, inicio, hechos })}`;
        if (paso.que === "correr") {
          const { tramo, km, dia } = paso.mudanza;
          const [desde, hasta] = tramos[tramo] as Extremos;
          await e.correr(ramal, `${desde} a ${hasta}`, km, dia);
          r.historia[tramo]?.push({ desde: dia, km });
          corridas.push(dia);
        } else {
          const [s] = await e.segmentos(ramal, paso.dia, "velocidad");
          if (!s) throw new Error(`Sin segmento: ${contexto}`);
          // Los km se piden como los ve quien corrige: en la numeración de hoy, o en la última de la versión que ya terminó.
          const ultima = corridas.findLast((d) => s.vigenteDesde < d && s.vigenteHasta && d < s.vigenteHasta);
          const lee = paso.desde ?? (s.vigenteHasta === null ? HOY : (ultima ?? s.vigenteDesde));
          const eran = kmEl(versiones[versionDel(versiones, paso.dia)] as Version, lee);
          expect([s.kmDesde, s.kmHasta].sort(), contexto).toEqual([...eran].sort());
          const van = kmEl(paso.va, lee);
          const [kmDesde, kmHasta] = s.kmDesde === eran[0] ? van : [van[1], van[0]];
          const pedido = {
            ...{ kmDesde, kmHasta, motivo, ...ACTO },
            ...(paso.desde === null ? { caso: "mal-cargado" } : { caso: "cambio", vigenteDesde: paso.desde }),
          };
          const conValor = { versionId: s.versionId, ...pedido, valor: { kmPorHora: paso.va.kmPorHora } };
          const seRechaza =
            paso.seRechaza === "puede" ? (await e.responde(CORRIGE, conValor)) !== 201 : paso.seRechaza === "si";
          if (seRechaza) {
            // Los pasos que dice el 422 son de los km: la velocidad iría aparte.
            quedan = siSeRechaza;
            const { mensaje } = await e.rechazarYSeguir(ramal, "velocidad", paso.dia, pedido);
            expect(mensaje, contexto).toContain("también le llegaría a otra versión");
          } else if (paso.seRechaza === "no") await e.escribir(CORRIGE, conValor);
          correcciones.push(seRechaza);
        }
        versiones = quedan;
        for (const dia of DIAS_DE_LA_HISTORIA) {
          const v = versiones[versionDel(versiones, dia)] as Version;
          const [desde, hasta] = kmEl(v, dia).sort((p, q) => p - q);
          expect(await e.dice(ramal, "velocidad", dia, "kmPorHora"), `${dia}, ${contexto}`).toEqual([
            [desde, hasta, v.kmPorHora],
          ]);
        }
      }
      await e.sinNadaSuelto(ramal);
    },
  );
});

it("REQ-RED-008: entre los casos y entre las historias hay de los que se guardan y de los que se rechazan", () => {
  const deDosVersiones = casos.filter((c) => [EXTREMO_QUE_CRUZABA, LOS_DOS_EXTREMOS].includes(c.operacion));
  for (const impedidas of [deDosVersiones.map((c) => !!c.hacer.impedida), correcciones]) {
    expect(impedidas.filter((x) => x).length).toBeGreaterThan(4);
    expect(impedidas.filter((x) => !x).length).toBeGreaterThan(4);
  }
});
