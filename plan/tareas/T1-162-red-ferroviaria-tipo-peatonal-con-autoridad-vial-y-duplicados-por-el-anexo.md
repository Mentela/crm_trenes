---
id: T1-162
titulo: Red ferroviaria: tipo peatonal rechazado con autoridad vial vigente y duplicados por el texto del anexo
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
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
- Plan (2026-12-02): 1) tests en `src/aplicacion/datosFijosDePaso.test.ts` con un extracto propio (ramal U2, p. 60)
  para cada criterio; 2) chequeo de autoridad vial vigente en `completarDatosFijosDePasoANivel`, después de tomar el
  candado del PaN; 3) `pasosCargados` toma la denominación de `datos_fijos_completados_de_pasos.texto_del_anexo` si
  se completó; 4) `pnpm verificar`.
- Hecho: `completarDatosFijosDePasoANivel` rechaza `tipo: "peatonal"` si el PaN tiene una fila de
  `autoridades_viales_de_pasos` con `vigente_hasta` nulo (`paso-a-nivel-invalido`, 422, `campo: "tipo"`), dentro de
  la transacción y con el candado que ya toma `pasoParaCambiar`. `pasosCargados` arma la clave con
  `coalesce(texto_del_anexo, denominacion)` y, si sigue «sin dato», con el texto de `sin_dato`.
- Sobre el test de duplicados: volver a cargar el **mismo archivo** no pasa por la clave (la fila ya cargada, misma
  página y fila con los mismos datos, se reconoce antes y no carga nada). El test lo cubre igual, y además carga el
  mismo anexo con otra numeración de páginas, que es donde decide la clave: da `duplicado` para las cinco filas,
  incluida la de la denominación completada (sin el arreglo, esa fila entraba como un PaN nuevo).
- La autoridad «cerrada» del test se inserta directo en la tabla: ningún caso de uso cierra la autoridad vial de un
  PaN vivo (solo la reemplaza o la cierra la baja), así que es el estado que puede traer una migración.
- Revisión: no hay herramienta de subagentes en esta sesión; la revisión con los criterios de `revisor-codigo` y
  `revisor-seguridad` se hizo en esta misma sesión (SQL parametrizado, sin cambios de esquema ni de contratos).
  Sin hallazgos.
- Requisitos: REQ-RED-013 ya estaba `hecho`; no cambia.
