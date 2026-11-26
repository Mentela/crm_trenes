// Reloj inyectable: ningún código de dominio llama a `new Date()` directo, así los plazos
// y los vencimientos se prueban con una hora fija.

export type Reloj = { ahora(): Date };

export const relojDelSistema: Reloj = { ahora: () => new Date() };

/** Reloj de tests: devuelve siempre la misma hora, o la que se fije con `avanzar`. */
export function relojFijo(inicio: Date | string): Reloj & { avanzar(ms: number): void } {
  let actual = new Date(inicio).getTime();
  return {
    ahora: () => new Date(actual),
    avanzar: (ms: number) => {
      actual += ms;
    },
  };
}
