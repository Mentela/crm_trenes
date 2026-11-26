import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./estilo/tokens.css";
import "./estilo/base.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { conectarSesion } from "./api.ts";
import { limpiarAvisos } from "./avisos/avisos.ts";
import { alVencerLaSesion, router } from "./rutas.tsx";
import { ProveedorSesion } from "./sesion/contexto.tsx";
import { configuracionDelEntorno, crearGestor, Sesion } from "./sesion/sesion.ts";

const clienteDeConsultas = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

async function arrancar(raiz: HTMLElement) {
  // La sesión se carga antes del primer render: las guardas de ruta la leen al resolver la primera dirección.
  const sesion = await Sesion.crear(crearGestor(configuracionDelEntorno()));

  conectarSesion({
    token: () => sesion.tokenDeAcceso(),
    renovar: () => sesion.renovar(),
    alVencer: () => void sesion.vencer(),
  });

  sesion.suscribir((evento) => {
    // Sin sesión no queda nada en caché (ni avisos a la vista) que otra cuenta pueda ver en esta pestaña.
    if (!sesion.usuario()) {
      clienteDeConsultas.clear();
      limpiarAvisos();
    }
    if (evento === "vencida") void alVencerLaSesion();
  });

  createRoot(raiz).render(
    <StrictMode>
      <ProveedorSesion sesion={sesion}>
        <QueryClientProvider client={clienteDeConsultas}>
          <RouterProvider router={router} context={{ sesion }} />
        </QueryClientProvider>
      </ProveedorSesion>
    </StrictMode>,
  );
}

const raiz = document.getElementById("raiz");
if (!raiz) throw new Error("Falta el elemento #raiz en index.html");
void arrancar(raiz);
