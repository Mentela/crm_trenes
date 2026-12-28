// Qué cambió de un suceso desde el alta (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3; Ley 25.326, arts. 4 y
// 10). Se lista todo cambio, sin mirar el estado del suceso ni si ya se comunicó: un envío se registra después de hecho, con la
// hora que declara quien lo registra (`enviadaEn`), así que al corregir un dato no se sabe si ya se había informado. Cuándo
// pasó a «informado» lo dice la fila del campo `estado`. Guardar desde el alta es más de lo que pide el criterio: lo decidió la
// sesión de revisión el 2026-12-28 (Interpretación: validar con el asesor).
//
// La lista sale en el expediente sin los datos reservados, así que cada campo del suceso se clasifica acá:
// - lo que sale de un catálogo, de un código, de un número, de una fecha o lo arma el sistema lleva sus valores;
// - lo que escribe una persona y hoy es público los lleva en las columnas reservadas, que salen solo con los datos
//   reservados: el valor viejo de un texto se corrigió quizás porque nombraba a alguien;
// - lo reservado (`TEXTOS_LIBRES` y el conductor y el jefe de tren) figura como cambiado y sin valores: ya tiene su tabla.
// Un campo nuevo sin clasificar hace fallar `db/migracion0039.test.ts` y, mientras, va sin valores.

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

/**
 * Los que escribe una persona sin ningún control y tienen su valor vigente público: sus valores van a las columnas marcadas
 * `reservado`. La migración 0039 tiene la misma lista.
 */
export const CON_VALORES_RESERVADOS: readonly string[] = [
  "tren",
  "locomotora",
  "origen",
  "destino",
  "clima",
  "magnitud.vagones",
];

/** Los que figuran como cambiados sin sus valores, tampoco reservados. */
export const SIN_VALORES: readonly string[] = [
  // Reservados en las exportaciones (`TEXTOS_LIBRES`; la 0037). El valor anterior de un texto va a `textos_de_la_auditoria`.
  "otros_datos",
  "descarte_de_hecho_relevante",
  "no_aplica[].fundamento",
  "magnitud.detalle",
  // El dato 3 del aviso, en la tabla reservada `personas_del_suceso`.
  "conductor",
  "jefe_tren",
];

/** Los que no son un cambio de los datos del suceso. */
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

export type CambioDelSuceso = {
  campo: string;
  con_valores: boolean;
  valor_anterior: string | null;
  valor_nuevo: string | null;
  valor_anterior_reservado: string | null;
  valor_nuevo_reservado: string | null;
};

const comoTexto = (valor: unknown): string | null => {
  if (valor === null || valor === undefined) return null;
  return typeof valor === "string" ? valor : JSON.stringify(valor);
};

/**
 * Los campos de la fila, con cada parte de la magnitud y de los «no aplica» por separado: no todas se clasifican igual. Sin
 * magnitud no hay vagones ni detalle.
 */
function camposDe({ no_aplica: noAplica, magnitud, ...resto }: FotoDeLaFila): Record<string, unknown> {
  const marcados = Array.isArray(noAplica) ? (noAplica as { dato: unknown; fundamento: unknown }[]) : [];
  const { vagones, detalle, ...otras } = (magnitud ?? {}) as Record<string, unknown>;
  return {
    ...resto,
    "magnitud.vagones": vagones ?? [],
    "magnitud.detalle": detalle || null,
    ...Object.fromEntries(Object.entries(otras).map(([parte, valor]) => [`magnitud.${parte}`, valor])),
    "no_aplica[].dato": marcados.map((m) => m.dato),
    "no_aplica[].fundamento": marcados.map((m) => m.fundamento),
  };
}

/**
 * Los cambios que se registran entre dos fotos del suceso. `personas` son los datos del aviso que están en otra tabla y la
 * escritura corrigió.
 */
export function cambiosDelSuceso(
  antes: FotoDeLaFila,
  despues: FotoDeLaFila,
  personas: readonly ("conductor" | "jefe_tren")[] = [],
): CambioDelSuceso[] {
  const anteriores = camposDe(antes);
  const nuevos = camposDe(despues);
  const cambiados = Object.keys({ ...anteriores, ...nuevos })
    .filter((campo) => !NO_SE_LISTAN.includes(campo))
    .map((campo) => ({ campo, anterior: comoTexto(anteriores[campo]), nuevo: comoTexto(nuevos[campo]) }))
    .filter(({ anterior, nuevo }) => anterior !== nuevo)
    .map(({ campo, anterior, nuevo }): CambioDelSuceso => {
      if (CON_VALORES.includes(campo)) {
        return { ...sinValores(campo), con_valores: true, valor_anterior: anterior, valor_nuevo: nuevo };
      }
      if (CON_VALORES_RESERVADOS.includes(campo)) {
        return { ...sinValores(campo), valor_anterior_reservado: anterior, valor_nuevo_reservado: nuevo };
      }
      return sinValores(campo);
    });
  return [...cambiados, ...personas.map(sinValores)];
}

const sinValores = (campo: string): CambioDelSuceso => ({
  campo,
  con_valores: false,
  valor_anterior: null,
  valor_nuevo: null,
  valor_anterior_reservado: null,
  valor_nuevo_reservado: null,
});
