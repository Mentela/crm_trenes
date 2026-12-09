/**
 * Importa un módulo por su URL ya resuelta (T1-169: el reintento del dibujo del mapa). Va aparte para que el test
 * registre qué URL se pidió; el empaquetador no la toca porque no la conoce al construir.
 */
export const importarModulo = (url: string): Promise<unknown> => import(/* @vite-ignore */ url);
