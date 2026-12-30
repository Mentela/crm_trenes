/**
 * Una tarea, un trabajo o un suscriptor mal declarado: el worker no arranca. El mensaje va entero al log (principal.ts), así
 * que se arma solo con lo que está escrito en el código: nombres, un cron, una zona o un número, nunca un dato ni lo que
 * dijo la base.
 */
export class RegistroInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "RegistroInvalido";
  }
}
