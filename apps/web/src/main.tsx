import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
// El design system (tokens, base y hojas de los componentes) entra con @crm/ui antes que las hojas del shell, para
// que el shell pise a los componentes y no al revés (ADR 0010).
import { escucharReconexion, limpiarAvisos, ProveedorSesion } from "@crm/ui";
import { conectarSesion } from "@crm/ui/sesion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { colaDeLaWeb } from "./pwa/cola.ts";
import { registrarServiceWorker } from "./pwa/registro.ts";
import { avisarVersionNueva } from "./pwa/version.ts";
import { alVencerLaSesion, router } from "./rutas.tsx";
import { sesionDelCliente } from "./sesion/cliente.ts";
import { olvidarRolNoHabilitado } from "./sesion/rolNoHabilitado.ts";
import { configuracionDelEntorno, crearGestor, Sesion } from "./sesion/sesion.ts";

const clienteDeConsultas = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

async function arrancar(raiz: HTMLElement) {
  // La sesión se carga antes del primer render: las guardas de ruta la leen al resolver la primera dirección.
  const sesion = await Sesion.crear(crearGestor(configuracionDelEntorno()));

  // El 401 que no se renueva vence la sesión; el 403 de rol reservado no habilitado solo avisa (T1-109).
  conectarSesion(sesionDelCliente(sesion));

  sesion.suscribir((evento) => {
    // Sin sesión no queda nada en caché (ni avisos a la vista) que otra cuenta pueda ver en esta pestaña.
    if (!sesion.usuario()) {
      clienteDeConsultas.clear();
      limpiarAvisos();
      olvidarRolNoHabilitado();
    }
    if (evento === "vencida") void alVencerLaSesion();
  });

  // Lo guardado sin conexión (T1-57) sale al arrancar, al volver la señal y cuando vuelve a entrar quien lo capturó.
  escucharReconexion({
    cola: colaDeLaWeb,
    usuario: () => sesion.usuario(),
    alCambiarSesion: (oyente) => sesion.suscribir(oyente),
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

// PWA (T1-68, ADR 0005): el service worker solo existe en el build; en desarrollo Vite sirve los módulos sueltos.
if (import.meta.env.PROD) {
  void registrarServiceWorker({
    contenedor: navigator.serviceWorker,
    alHaberVersionNueva: avisarVersionNueva,
    recargar: () => window.location.reload(),
    ventana: window,
  });
}

const raiz = document.getElementById("raiz");
if (!raiz) throw new Error("Falta el elemento #raiz en index.html");
void arrancar(raiz);
