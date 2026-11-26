// Cliente de la API para la web. Por ahora solo la salud; cada módulo suma sus consultas en su carpeta web/.
// En desarrollo Vite reenvía /api/* a la API (vite.config.ts).

export class ErrorDeApi extends Error {
  constructor(
    readonly estado: number,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorDeApi";
  }
}

export type Salud = { estado: "ok" };

export async function obtenerSalud(senal?: AbortSignal): Promise<Salud> {
  const respuesta = await fetch("/api/salud", { signal: senal ?? null, headers: { accept: "application/json" } });
  if (!respuesta.ok) throw new ErrorDeApi(respuesta.status, `La API respondió ${respuesta.status}`);
  const cuerpo: unknown = await respuesta.json();
  if (typeof cuerpo !== "object" || cuerpo === null || (cuerpo as { estado?: unknown }).estado !== "ok") {
    throw new ErrorDeApi(respuesta.status, "La API respondió algo inesperado");
  }
  return { estado: "ok" };
}
