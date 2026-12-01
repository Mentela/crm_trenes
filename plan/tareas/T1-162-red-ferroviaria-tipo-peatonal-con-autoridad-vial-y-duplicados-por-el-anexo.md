---
id: T1-162
titulo: Red ferroviaria: tipo peatonal rechazado con autoridad vial vigente y duplicados por el texto del anexo
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-100]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar dos huecos que dejó T1-100 al completar los datos fijos de un paso a nivel (revisión de la PR #172).

## Criterio de aceptación

- **Peatonal con autoridad vial.** `completarDatosFijosDePasoANivel` (`src/aplicacion/datosFijosDePaso.ts`) rechaza completar el tipo de un PaN como «peatonal» si el PaN tiene una autoridad vial vigente (`red_ferroviaria.autoridades_viales_de_pasos` con `vigente_hasta` nulo): un paso peatonal no tiene autoridad vial (técnico 27.10.4), la misma regla que ya aplica `asignarAutoridadVialDePaso` (`src/aplicacion/autoridadVial.ts`) en el otro sentido. Error por campo (`campo: "tipo"`, con un mensaje que dice que el PaN tiene autoridad vial vigente), con el código de validación del caso de uso, sin escribir nada. La consulta se hace con el candado del PaN que ya toma el caso de uso, así una asignación de autoridad y un completado concurrentes se ordenan. Tests: con autoridad vigente se rechaza y el PaN sigue «sin dato»; sin autoridad, o con la autoridad cerrada, pasa; completar «vehicular» con autoridad vigente pasa.
- **Duplicados con el texto del anexo.** `pasosCargados` (`src/aplicacion/pasosANivel.ts`) arma la clave (ramal, km y denominación) con la denominación que imprimió el anexo (el texto guardado en `sin_dato` o en `datos_fijos_completados_de_pasos`), no con la columna `denominacion` completada después; así una nueva carga del mismo anexo sigue detectando el PaN como duplicado aunque se haya completado su denominación. Test: cargar un anexo, completar la denominación de un PaN que la traía «sin dato» y volver a cargar el mismo anexo da `duplicado` para esa fila (no un PaN nuevo).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #172 (T1-100), 2026-12-01.
- REQ-RED-013; técnico 27.10.4; contrato 24.3.3.

## Notas

- Creada por T1-158 (2026-12-01).
