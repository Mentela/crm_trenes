---
id: T1-379
titulo: Red ferroviaria: rutas de escritura de ramales, tramos, estaciones, pasos a nivel y obras de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-378]
requisitos: [REQ-RED-001, REQ-RED-004]
requiere_humano: true
---

## Objetivo

Seguimiento de T1-375 (datos de prueba), 2026-12-22. Los casos de uso que cargan la red existen y tienen tests, pero ninguna ruta los llama: `src/http/index.ts` solo tiene `GET`. Sin ellas, la red no se carga por la aplicación, ni en la demo ni en producción.

## Criterio de aceptación

- Rutas de escritura sobre los casos de uso que ya hay en `src/aplicacion/`, sin reglas nuevas: `importarListadoDeRamales` (tramos y ramales), `registrarPunto` e `importarCoordenadasDelAnexo2` (estaciones), `importarPasosANivel` e `importarObrasDeArte`. Se suma lo que haga falta para que una base recién migrada llegue a tenerlos (la línea, el eje, la situación y los responsables).
- Cada una con su permiso, el alcance por empresa, línea y ramal, la entrada validada con esquema, errores problem+json y su entrada en el OpenAPI, como las de lectura. Quién puede escribir la red lo confirma una persona antes de implementar; se propone solo el rol `concesionario`.
- Tests por ruta atendidos con `crm_app` (201, 400, 403 por rol y por alcance, 409 al repetir), con la auditoría y el evento. Los que cubren un requisito lo nombran en el título.
- `SPEC.md`: la sección «Rutas HTTP» deja de decir «Todas `GET`» y suma las nuevas.
- `pnpm verificar` en verde.

## Fuentes

- PBCG 3.2.2.1; PBCP de cada línea, anexo 1; `modulos/red-ferroviaria/SPEC.md`.

## Notas

- **Humana:** decide quién escribe el inventario de la concesión.
- Si no entra en una PR, se parte por tipo de activo, con una tarea por parte.
- La usa [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md).
