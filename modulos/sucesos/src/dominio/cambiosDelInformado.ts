// Qué cambió de un suceso desde que se informó (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3; Ley 25.326,
// arts. 4 y 10). «Informado» es el estado del suceso (`EstadoDelSuceso` de `contratos.ts`), al que pasa con los once datos del
// aviso completos (SO-PE-001 V.1.1.1; `informarSuceso`), el mismo que usa `impedimentoDeLaCorreccion` (T1-442). Se listan los
// cambios hechos en ese estado o en uno posterior.
//
// La lista sale en el expediente sin los datos reservados, así que cada campo del suceso se clasifica acá. Lleva valores solo
// lo que sale de un catálogo, de un código, de un número, de una fecha o lo arma el sistema. Lo reservado (`TEXTOS_LIBRES`) y
// lo que escribe una persona figura como cambiado, sin ninguno de los dos valores: el valor viejo de un texto se corrigió
// quizás porque nombraba a alguien. Un campo nuevo sin clasificar hace fallar `db/migracion0039.test.ts` y, mientras, va sin
// valores.

/** Los campos que llevan el valor anterior y el nuevo. La migración 0039 tiene la misma lista y rechaza los demás. */
export const CON_VALORES: readonly string[] = [
  "linea",
  "ramal",
  "km",
  "fuera_de_la_concesion",
  "tramo_id",
  "estado",
  "clase",
  "categoria",
  "subtipo",
  "gravedad",
  "registro",
  "no_conformidad",
  "hora_suceso",
  "hora_conocimiento",
  "con_terceros",
  "victimas_fatales",
  "heridos_graves",
  "heridos_leves",
  "interrumpe",
  "afecta_via_principal",
  "incendio",
  "derrame",
  "dano_ambiental",
  "danos_via_m",
  "acceso_vehicular",
  "no_aplica[].dato",
  "datos_faltantes",
  "motivos_de_hecho_relevante",
  "inicio_trabajos",
  "normalizado_en",
  "cerrado_en",
];

/** Los que figuran como cambiados sin sus valores. */
export const SIN_VALORES: readonly string[] = [
  // Reservados en las exportaciones (`TEXTOS_LIBRES`; la 0037).
  "otros_datos",
  "descarte_de_hecho_relevante",
  "no_aplica[].fundamento",
  // El detalle es reservado, y el número y el estado de cada vagón se escriben a mano.
  "magnitud",
  // El dato 3 del aviso, en la tabla reservada `personas_del_suceso`.
  "conductor",
  "jefe_tren",
  // El valor vigente es público, pero se escriben a mano sin ningún control: el anterior pudo nombrar a alguien.
  "tren",
  "locomotora",
  "origen",
  "destino",
  "clima",
];

/** Los que no son un cambio del suceso informado. */
export const NO_SE_LISTAN: readonly string[] = [
  // No cambian después del alta.
  "id",
  "numero",
  "empresa_id",
  "registrado_por",
  "registrado_en",
  // Cambian solos con cada escritura; la versión y la hora van en la fila de cada cambio.
  "version",
  "actualizado_en",
  // La extiende la dueña del esquema, no la aplicación (contrato 24.3.3).
  "conservar_hasta",
  // Quién lo hizo: la lista no lo lleva.
  "cerrado_por",
];

/** La fila de `sucesos.sucesos` con sus columnas, como la da `to_jsonb`. */
export type FotoDeLaFila = Readonly<Record<string, unknown>>;

export type CambioDelInformado = {
  campo: string;
  con_valores: boolean;
  valor_anterior: string | null;
  valor_nuevo: string | null;
};

const comoTexto = (valor: unknown): string | null => {
  if (valor === null || valor === undefined) return null;
  return typeof valor === "string" ? valor : JSON.stringify(valor);
};

/** Los campos de la fila, con el dato y el fundamento de cada «no aplica» por separado: uno es público y el otro no. */
function camposDe({ no_aplica: noAplica, ...resto }: FotoDeLaFila): Record<string, unknown> {
  const marcados = Array.isArray(noAplica) ? (noAplica as { dato: unknown; fundamento: unknown }[]) : [];
  return {
    ...resto,
    "no_aplica[].dato": marcados.map((m) => m.dato),
    "no_aplica[].fundamento": marcados.map((m) => m.fundamento),
  };
}

/**
 * Los cambios que se registran entre dos fotos del suceso: ninguno si todavía no estaba informado. `personas` son los datos
 * del aviso que están en otra tabla y la escritura corrigió.
 */
export function cambiosDelInformado(
  antes: FotoDeLaFila,
  despues: FotoDeLaFila,
  personas: readonly ("conductor" | "jefe_tren")[] = [],
): CambioDelInformado[] {
  if (antes.estado === "registrado") return [];
  const anteriores = camposDe(antes);
  const nuevos = camposDe(despues);
  const cambiados = Object.keys(nuevos)
    .filter((campo) => !NO_SE_LISTAN.includes(campo))
    .map((campo) => ({ campo, anterior: comoTexto(anteriores[campo]), nuevo: comoTexto(nuevos[campo]) }))
    .filter(({ anterior, nuevo }) => anterior !== nuevo)
    .map(({ campo, anterior, nuevo }) =>
      CON_VALORES.includes(campo)
        ? { campo, con_valores: true, valor_anterior: anterior, valor_nuevo: nuevo }
        : sinValores(campo),
    );
  return [...cambiados, ...personas.map(sinValores)];
}

const sinValores = (campo: string): CambioDelInformado => ({
  campo,
  con_valores: false,
  valor_anterior: null,
  valor_nuevo: null,
});
