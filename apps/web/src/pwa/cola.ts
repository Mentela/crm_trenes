// La cola de escritura sin conexión de la web (T1-57, ADR 0005): una sola por pestaña, la que vuelve a enviar al
// recuperar la señal (main.tsx), la que muestra la franja «Sin conexión» y la que se vacía al cerrar la sesión.
// IndexedDB se abre recién la primera vez que se usa.

import { crearColaSinConexion } from "@crm/ui";

export const colaDeLaWeb = crearColaSinConexion();
