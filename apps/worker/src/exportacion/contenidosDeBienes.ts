// Qué sale del contenido de cada informe conjunto y de cada inventario inicial cuando la exportación completa se pide sin
// los datos reservados (T1-509; REQ-PLA-011 y REQ-PLA-003; Ley 25.326, art. 4; técnico 9.2.6). Son la línea de base de la
// concesión (contrato 5.4.2 y 9.6.7), así que quien recibe los datos los necesita, pero llevan nombres de personas. La
// migración los marca `reservado`: salen por `reglasDeReservadas` (T1-563), y sin estas reglas quedarían afuera enteros.
//
// - Lista blanca: sale en claro solo el campo que está en la forma, con el tipo que dice. Lo que nombra a una persona, un
//   campo que no está y un valor de otro tipo salen «[reservado]», con todo lo que tengan adentro. Un nulo sigue nulo.
// - Un contenido entero de otra forma sale «[reservado]». La regla no lanza: el pedido fallaría en cada intento por la
//   misma fila (PR #491).
// - La huella del inventario es pública: está en el acta, en la auditoría y en los eventos. Lo que impide probar nombres con
//   ella es el valor al azar del contenido (`sal`; T1-564), que se tapa. Si una huella se calculó sin él, la de un inventario
//   o la de un pedido de antes, el informe y el inventario de esa línea salen enteros como «[reservado]». Eso no protege los
//   nombres de esa línea: se pueden seguir probando con el resto del paquete, donde ya salían las demás tablas y la
//   auditoría. Tapar no lo empeora; lo que lo resuelve es el valor al azar, y solo en las huellas que se calculan con él.
import { type Kysely, type Manifiesto, type ReglaDeColumna, sql } from "@crm/db";
import { MARCA_DE_RESERVADO } from "./reservadosDeLosEventos.ts";

/** Qué se espera en un lugar: algo que se tapa, un valor simple, una lista o un objeto con esos campos y ningún otro. */
type Forma = "tapar" | "string" | "number" | "boolean" | readonly [Forma] | { readonly [campo: string]: Forma };

const VERTICE = { lat: "number", lon: "number" } as const;

/** `BienDelInformeCerrado` de bienes. En claro van códigos, fechas y los textos que T1-499 dejó en claro en sus tablas. */
const BIEN = {
  bienId: "string",
  tipo: "string",
  descripcion: "string",
  ramal: "string",
  existencia: "string",
  relevamiento: {
    id: "string",
    bienId: "string",
    empresaId: "string",
    existencia: "string",
    estadoFisico: "string",
    // Puede nombrar a las partes de un litigio.
    estadoJuridico: "tapar",
    // Pueden nombrar a la otra parte.
    contratosYGravamenes: [{ tipo: "string", descripcion: "tapar", referencia: "tapar" }],
    fecha: "string",
    responsable: "tapar",
    version: "number",
    registradoPor: "string",
    registradoEn: "string",
    actualizadoPor: "string",
    actualizadoEn: "string",
  },
  enDiscrepancia: "boolean",
  observaciones: [
    {
      id: "string",
      bienId: "string",
      empresaId: "string",
      texto: "string",
      datoDelAnexo: { campo: "string", valor: "string" },
      pideDesafectacion: "boolean",
      fotos: [
        {
          id: "string",
          huella: "string",
          nombre: "tapar",
          autor: "tapar",
          capturadaEn: "string",
          registradaPor: "string",
          registradaEn: "string",
        },
      ],
      registradaPor: "string",
      registradaEn: "string",
    },
  ],
  ocupaciones: [
    {
      id: "string",
      bienId: "string",
      empresaId: "string",
      linea: "string",
      ramal: "string",
      zona: { poligono: [VERTICE], tramo: { ramal: "string", kmDesde: "number", kmHasta: "number" } },
      caracter: "string",
      // Puede nombrar a quien ocupa.
      detalle: "tapar",
      // Hoy no se guarda en el contenido, pero su tipo la admite.
      identidad: "tapar",
      desde: "string",
      liberadaEl: "string",
      version: "number",
      registradaPor: "string",
      registradaEn: "string",
      actualizadaPor: "string",
      actualizadaEn: "string",
    },
  ],
} as const satisfies Forma;

const INFORME = { bienes: [BIEN] } as const satisfies Forma;

/** `ContenidoDelInventarioInicial` de bienes: los bienes del informe, con su versión, su km y su estado. */
const INVENTARIO = {
  empresaId: "string",
  linea: "string",
  informeConjuntoId: "string",
  fechaDelActa: "string",
  referenciaDelActa: "string",
  bienes: [{ ...BIEN, version: "number", km: "number", estado: "string" }],
  // Con él y la huella se pueden probar nombres (T1-564).
  sal: "tapar",
} as const satisfies Forma;

const esLista = (forma: Forma): forma is readonly [Forma] => Array.isArray(forma);

function tapar(valor: unknown, forma: Forma): unknown {
  if (valor === null) return null;
  if (typeof forma === "string") return typeof valor === forma ? valor : MARCA_DE_RESERVADO;
  if (esLista(forma)) return Array.isArray(valor) ? valor.map((v) => tapar(v, forma[0])) : MARCA_DE_RESERVADO;
  if (typeof valor !== "object" || Array.isArray(valor)) return MARCA_DE_RESERVADO;
  return Object.fromEntries(
    // Con `hasOwn`, una clave como `constructor` no encuentra nada heredado.
    Object.entries(valor).map(([clave, v]) => [
      clave,
      tapar(v, Object.hasOwn(forma, clave) ? (forma[clave] ?? "tapar") : "tapar"),
    ]),
  );
}

/** Las rutas de lo que se tapa en esa forma, como `bienes[].relevamiento.responsable`. */
function camposTapados(forma: Forma, ruta = ""): string[] {
  if (typeof forma === "string") return forma === "tapar" ? [ruta] : [];
  if (esLista(forma)) return camposTapados(forma[0], `${ruta}[]`);
  return Object.entries(forma).flatMap(([campo, f]) => camposTapados(f, ruta ? `${ruta}.${campo}` : campo));
}

/** En el manifiesto del paquete: qué se tapó en una columna que sale con una parte reservada. */
export type ContenidoTapado = {
  /** `esquema.tabla.columna`. */
  columna: string;
  /** Los campos que salen «[reservado]» si tienen algo. También sale así cualquier otro que la exportación no conoce. */
  campos: string[];
  /** Los ids de las filas en las que el contenido salió «[reservado]» entero. */
  enteros: string[];
};

/** Va en `notas` del manifiesto del paquete, solo sin los datos reservados. */
export const NOTA_DE_LOS_CONTENIDOS =
  "La columna contenido de bienes/informes_conjuntos.csv y de bienes/inventarios_iniciales.csv sale con «[reservado]» en " +
  "los campos que nombran a personas o permiten identificarlas: los lista contenidosTapados. También sale así cualquier " +
  "campo que esta exportación no conoce. Las filas de enteros salen con todo el contenido reservado, por uno de tres " +
  "motivos: una huella de su línea se calculó sin un valor al azar; el contenido no tiene la forma esperada; o la " +
  "exportación no pudo leer bienes/inventarios_iniciales o bienes/pedidos_de_congelamiento, y entonces salen así todas " +
  "(las tablas que no se pudieron leer están en excluidos.tablasSinPermiso del esquema bienes). Si la huella se calculó " +
  "sin el valor al azar, reservar el contenido no alcanza para proteger los nombres de esa línea: lo que los protege es " +
  "ese valor, y esa huella no lo tiene. La columna " +
  "huella de los inventarios y la de bienes/pedidos_de_congelamiento.csv es la del contenido original, no la del que sale " +
  "acá: se comprueba solo con la exportación que lleva los datos reservados.";

const FORMA_DE_LA_SAL = "^[0-9a-f]{64}$";

/**
 * Los informes conjuntos con alguna huella calculada sin el valor al azar, la de su inventario o la de un pedido, abierto o
 * terminado: con ella se pueden probar nombres (Ley 25.326, art. 4), y el contenido tapado en parte lo haría más fácil.
 * `null` si quien exporta no puede leer alguna de las dos tablas: no se sabe cuáles son. Va en la foto de la exportación.
 */
export async function leerInformesConHuellaSinSal(foto: Kysely<object>): Promise<ReadonlySet<string> | null> {
  const { rows: permisos } = await sql<{ puede: boolean }>`
    select has_schema_privilege('bienes', 'USAGE')
       and has_table_privilege('bienes.inventarios_iniciales', 'SELECT')
       and has_table_privilege('bienes.pedidos_de_congelamiento', 'SELECT') as puede`.execute(foto);
  if (!permisos[0]?.puede) return null;
  const { rows } = await sql<{ informe: string }>`
    select informe_conjunto_id as informe from bienes.inventarios_iniciales
     where coalesce(contenido ->> 'sal', '') !~ ${FORMA_DE_LA_SAL}
    union
    select informe_conjunto_id from bienes.pedidos_de_congelamiento
     where coalesce(sal, '') !~ ${FORMA_DE_LA_SAL}`.execute(foto);
  return new Set(rows.map((r) => r.informe));
}

/**
 * Las dos reglas del esquema `bienes` para `reglasDeReservadas`, y lo que hay que decir en el manifiesto después de
 * exportar. Se arman de nuevo en cada intento, porque anotan las filas que salieron enteras.
 */
export function reservarContenidosDeBienes(informesConHuellaSinSal: ReadonlySet<string> | null) {
  const crear = (tabla: string, forma: Forma, columnaDelInforme: string) => {
    const enteros = new Set<string>();
    const regla: ReglaDeColumna = (fila) => {
      let sale: unknown = MARCA_DE_RESERVADO;
      const informe = fila[columnaDelInforme];
      if (informesConHuellaSinSal && informe && !informesConHuellaSinSal.has(informe)) {
        try {
          sale = tapar(JSON.parse(fila.contenido ?? ""), forma) ?? MARCA_DE_RESERVADO;
        } catch {
          // El error puede citar el contenido: no se guarda ni se escribe.
        }
      }
      if (sale === MARCA_DE_RESERVADO) enteros.add(fila.id ?? "");
      return JSON.stringify(sale);
    };
    return { columna: `${tabla}.contenido`, forma, enteros, regla };
  };
  const informes = crear("informes_conjuntos", INFORME, "id");
  const inventarios = crear("inventarios_iniciales", INVENTARIO, "informe_conjunto_id");
  return {
    reglas: {
      "informes_conjuntos.contenido": informes.regla,
      "inventarios_iniciales.contenido": inventarios.regla,
    },
    /** Solo las columnas que salieron: si el rol no puede leer una tabla, no hay nada que decir de ella. */
    tapados: ({ esquema, columnasTratadas = [] }: Manifiesto): ContenidoTapado[] =>
      [informes, inventarios]
        .filter(({ columna }) => columnasTratadas.includes(columna))
        .map(({ columna, forma, enteros }) => ({
          columna: `${esquema}.${columna}`,
          campos: camposTapados(forma).sort(),
          enteros: [...enteros].sort(),
        })),
  };
}
