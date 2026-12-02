---
id: T1-71
titulo: Red ferroviaria: inventario de inicio congelado en el acta de TdP y discrepancias para el informe inicial
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-17, T1-41, T1-120]
requisitos: [REQ-RED-022, REQ-RED-023]
requiere_humano: true
---

## Objetivo

Congelar la red al labrar el acta de TdP y registrar las discrepancias con el pliego para el informe inicial. Fija un derecho (el escudo de los dos primeros años) y caduca otro (observaciones fuera de término): lo aprueba una persona.

## Criterio de aceptación

- Al registrar el acta de TdP se congela una versión de toda la red (tramos, situación, clases, velocidades, superestructura, PaN, OdA y calificaciones) con su huella; editarla falla.
- La comparación entre el inventario de inicio y la red vigente a una fecha lista por elemento qué atributo empeoró y desde cuándo.
- Corregir un dato del pliego deja valor original, nuevo, fuente del relevamiento y autor; el listado de discrepancias por línea sale para el informe inicial; cerrado el informe inicial, una observación nueva de estado sobre un elemento del inventario inicial se rechaza como fuera de término.
- Pasa REQ-RED-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 6.1.1 a 6.1.6, 6.3.5, 9.6.7 y 1.1.1.78; circular 2, C63; circular 5, C112 y C125

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Plan (T1-71, variante autónoma de delta4c-dev:feature): 1) reglas puras de la huella, del orden de cada atributo, de la racha «desde cuándo» y de las validaciones (`src/dominio/huella.ts`, `src/dominio/inventarioDeInicio.ts`); 2) migración `0016-inventario-de-inicio-y-discrepancias.sql` (inventario, cierre y discrepancias inalterables; trigger de fuera de término); 3) casos de uso en `src/aplicacion/inventarioDeInicio.ts`; 4) contratos, eventos y SPEC.md; 5) `pnpm verificar` y revisión.
- Hecho: `registrarActaDeTdP` congela la red de la línea que rige el día de la TdP (tramos con su situación, segmentos de clase, velocidad, carga por eje y superestructura, PaN y OdA de la concesión con su calificación) con la huella SHA-256 del JSON canónico; uno por línea; la base rechaza UPDATE (también al migrador), DELETE y TRUNCATE. `inventarioDeInicio` lo devuelve con la huella recalculada. `compararConElInventarioDeInicio` lista por elemento qué atributo empeoró, el valor inicial y el actual, y desde cuándo rige peor (primer día de la última racha peor), y los elementos que ya no rigen. `registrarDiscrepancia` asienta correcciones (valor original leído de la red el día del relevamiento, valor nuevo, acta y fotos con fecha y ubicación, autor) y observaciones de estado; `cerrarInformeInicial` cierra la oportunidad y desde entonces una discrepancia nueva se rechaza `fuera-de-termino` (aplicación y base). `discrepanciasDelInformeInicial` da el listado por línea. Eventos nuevos: `inventario-de-inicio-congelado`, `discrepancia-registrada`, `informe-inicial-cerrado`.
- Decisiones (Interpretación: validar con el asesor): orden de la situación (clausurado definitivo < no operativa < a la demanda < en operación o en traspaso) y de la protección del PaN (pasiva < fonoluminosa < barrera manual < barrera automática); la superestructura no tiene orden y no se compara; un tramo desafectado o un PaN dado de baja no es un empeoramiento (sale en `sinVigencia`); la calificación de OdA rige desde el día siguiente a la inspección; la corrección se asienta para el informe y no cambia la red vigente (eso sigue con `cambiarSituacion`, `cambiarClaseDeVia`, etc.); después del cierre se rechaza toda discrepancia nueva de la línea, no solo las observaciones.
- Fuera de alcance / seguimientos: sin rutas HTTP ni pantalla (otra tarea); el PDF del acta firmada, la constancia de quién firmó y la comunicación fehaciente de la huella (ADR 0017, A y D) son del inventario de bienes (T1-167): acá el acta va por su referencia y la huella se encadena en la auditoría; el cierre del informe inicial de la red se registra en el módulo y no escucha `bienes.informe-conjunto-cerrado` (convendría una tarea que lo suscriba); `registrarDiscrepancia` lee todos los elementos del tipo en la línea para encontrar uno (aceptable con los volúmenes del pliego).
- Revisión (PR #215): `compararConElInventarioDeInicio` usa como línea de base el acta de TdP con las correcciones del informe inicial encima (`lineaDeBase` del dominio; la última por fecha de relevamiento) y las devuelve en `correcciones`: poner la red al día con lo relevado ya no sale como empeoramiento (contrato 6.1.4 a 6.1.6; circular 5, C125 (b); «Interpretación: validar con el asesor», queda en SPEC.md). `cerrarInformeInicial` rechaza (`informe-inicial-invalido`, 422) una línea sin inventario de inicio y un cierre anterior a la última discrepancia relevada. Pendiente para el asesor u otra tarea: si el cierre puede ser anterior a la TdP (hoy el test lo admite) y un control en la base de `relevado_el` contra `cerrado_el`.
- Revisión 2 (PR #215, hallazgos graves): `registrarDiscrepancia` rechaza (`discrepancia-invalida`, 422) en un atributo comparable un valor nuevo que no es de su dominio o no tiene la forma del original (`erroresDelValorCorregido`, `valorComparable`), y pasados 120 días de la TdP rechaza toda discrepancia nueva (`fuera-de-termino`) aunque no se haya registrado el cierre (`finDelInformeInicial`; «Interpretación: validar con el asesor»). `lineaDeBase` deja fuera, y devuelve en `correccionesNoAplicadas` con su motivo, las correcciones relevadas después de ese plazo, las hechas sobre un valor que no es el del acta (`valor_original`) y las de valor no comparable. Pendiente para el orquestador o el asesor: exigir `relevadoEl` desde la TdP (el test actual aplica una corrección relevada antes), exigir el inventario de inicio para asentar una discrepancia y la conformidad de BCyL y la CNRT antes de que una corrección mueva la línea de base (decisión de arquitectura).
- Verificación: tests de dominio, de la migración y de integración contra la base real (`inventarioDeInicio.test.ts` en `dominio/`, `db/` y `aplicacion/`) y `pnpm verificar`.
