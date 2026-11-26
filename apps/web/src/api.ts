// Consultas propias del shell sobre `pedir` de @crm/ui (ADR 0010): por ahora solo la salud del panorama. El cliente
// HTTP, con el token de la sesión, vive en @crm/ui; cada módulo arma sus consultas en su carpeta web/.
// En desarrollo Vite reenvía /api/* a la API (vite.config.ts).

import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";

export type Salud = { estado: "ok" };

export async function obtenerSalud(senal?: AbortSignal, cliente: Pedir = pedir): Promise<Salud> {
  const respuesta = await cliente("/api/salud", { signal: senal ?? null });
  if (!respuesta.ok) throw new ErrorDeApi(respuesta.status, `La API respondió ${respuesta.status}`);
  const cuerpo: unknown = await respuesta.json();
  if (typeof cuerpo !== "object" || cuerpo === null || (cuerpo as { estado?: unknown }).estado !== "ok") {
    throw new ErrorDeApi(respuesta.status, "La API respondió algo inesperado");
  }
  return { estado: "ok" };
}
