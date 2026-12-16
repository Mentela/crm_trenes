---
id: T1-141
titulo: Sucesos: estadística de convenios y estado de situación reproducibles al corte
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-32, T1-34]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontraron las revisiones de las PR #157 (T1-32, convenios con el operador de pasajeros) y #158 (T1-34, tablero y estado de situación): las dos consultas prometen que el mismo corte da el mismo contenido, pero leen datos del suceso que se pueden editar después del corte, y la estadística no escala.

## Criterio de aceptación

- **Estadística de convenios al corte (REQ-SUC-029).** `estadisticaDeConvenios` (`src/aplicacion/convenios.ts`) da lo mismo para el mismo corte aunque el suceso se edite después. Opción elegida, si es viable: congelar en `sucesos.vinculos_con_convenio`, al vincular, lo que la estadística suma del suceso (línea, ramal, clase, gravedad, hora del suceso: lo que hoy lee de `sucesos.sucesos`), con su migración y el relleno de los vínculos existentes. Si no es viable, se acota la promesa en `modulos/sucesos/SPEC.md` y se explica en Notas. En los dos casos, test que emita la estadística a un corte, edite el suceso después del corte (línea, ramal o clasificación) y vuelva a pedir el mismo corte: mismo resultado (o el resultado que la SPEC acotada promete).
- **Agregación en SQL.** La cuenta de demandas avisadas en plazo deja de traer las demandas con `where("suceso_id", "in", conDemandas)` (una lista que puede tener miles de ids): se agrega en la consulta (join o subconsulta con los mismos filtros de alcance, período y corte). Si el plazo de cada demanda sale de `relojDeDemanda` del dominio, se trae solo lo necesario con el join en lugar del `in (...)`. Test con varias demandas que siga dando la misma estadística.
- **Línea sin convenio.** `editarSuceso` (`src/aplicacion/sucesos.ts`) responde 422 con su código (p. ej. `convenio-no-rige-en-la-linea`, con `errores` en `linea`) si el suceso tiene un vínculo con un convenio que no rige en la línea nueva (la misma regla que `validarVinculoConConvenio` aplica al vincular). La comprobación vive en `src/aplicacion/convenios.ts` y se llama desde `editarSuceso`. Test HTTP: mover a otra línea un suceso con convenio que no rige ahí → 422 y el suceso no cambia; sin convenio, sigue igual.
- **Estado de situación al corte por hora de carga (REQ-SUC-034).** `datosAlCorte` (`src/aplicacion/tablero.ts`) filtra, además de la hora del hecho (`hora_suceso`, `cerrado_en`), por la hora en que se cargó: el suceso con `registrado_en <= corte` y cada hito o cambio que use el estado con su hora de carga (su `registrado_en` o el historial) `<= corte`. Test: un hito con hora del hecho anterior al corte pero cargado después no aparece en el estado al corte, y el contenido (y su huella) no cambia al cargarlo.
- `pnpm verificar` pasa.

## Fuentes

- Revisiones de las PR #157 (T1-32) y #158 (T1-34), 2026-11-30.
- REQ-SUC-028, REQ-SUC-029, REQ-SUC-034; anexo 4 de los PBCP.

## Notas

- Creada por T1-139 (2026-11-30). La parte de recurrencia y parte/registro de las mismas revisiones va en T1-142.
- Hecho (T1-141, 2026-12-15). Plan: (1) migración 0018 con las fotos de lo que suma la estadística y la hora de carga de los relojes; (2) estadística al corte sobre la foto vigente, con demandas agregadas en SQL; (3) línea sin convenio en `editarSuceso`; (4) estado de situación filtrado por hora de carga. TDD con tests de integración contra la base real.
- Estadística al corte: en lugar de congelar en `vinculos_con_convenio` al vincular (la opción propuesta), se guardan fotos inalterables en `datos_del_vinculo`: una al vincular y otra en cada edición del suceso vinculado que cambia lo que se suma (empresa, línea, ramal, clase, gravedad, hora del suceso y víctimas), con la hora de la aplicación. La estadística a un corte toma la última foto registrada hasta el corte (subconsulta lateral) y aplica el alcance, el período y los filtros sobre ella. Así una edición posterior al corte no cambia el resultado y una anterior sí cuenta (congelar al vincular habría ignorado toda reclasificación posterior al vínculo, también las anteriores al corte). Además `vinculos_con_convenio` es inalterable por trigger. Relleno: una foto por vínculo existente con los datos del suceso al migrar y la hora del vínculo.
- Agregación en SQL: las demandas, avisadas y avisadas en plazo se cuentan en otra subconsulta lateral por vínculo; en plazo compara `aviso_enviado_en` con el `vence` guardado del reloj `demanda:<id>` (el que contó `relojDeDemanda` con el plazo y el calendario del convenio), sin la lista `in (...)`.
- Línea sin convenio: `exigirConvenioEnLaLinea` (convenios.ts) desde `editarSuceso`: 422 `convenio-no-rige-en-la-linea` con el error en `linea`.
- Estado de situación: el suceso entra si `registrado_en <= corte`; cada reloj si su `registrado_en <= corte`, y su cumplimiento o descarte solo si su hora de carga (`cumplimiento_registrado_en`, `descarte_registrado_en`, columnas nuevas que pone un trigger de la base al pasar de nulo a valor y que no se pueden cambiar) también es hasta el corte. Esas horas son del reloj de la base, como los `registrado_en` existentes; por eso el test (`http/estadoDeSituacionAlCorte.test.ts`) corre con la hora real. Límite que queda en la SPEC: una corrección posterior de ramal, km o clasificación del suceso, o de las horas de un reloj abierto, sí cambia el estado al corte (sale como otro informe).
- `db/esquema.ts`: además de la tabla nueva al final, dos columnas en el tipo de `relojes_del_suceso` (línea ~140, lejos de lo que toca la PR #237, que está en ~218).
- Revisión: hecha por la sesión con los criterios de revisor-codigo y revisor-seguridad (no había herramienta de subagentes). Corregido: bloqueo del suceso al tomar la foto (vínculo y edición concurrentes) y subconsulta de demandas por `suceso_id` para usar su índice. Queda como decisión: el alcance de la estadística se aplica sobre la foto al corte (un suceso que pasó a otro ramal después del corte sigue contando, como agregado, en el ramal del corte).
- `datos_del_vinculo` cuelga del suceso: entra en `HIJAS_DEL_SUCESO` de `aplicacion/exportacion.ts` para que la exportación la filtre por el alcance del suceso (sin eso la exportación rechaza la tabla).
- Ajustada por T1-323 (2026-12-15, PR #349): la decisión «el alcance de la estadística se aplica sobre la foto al corte» queda reemplazada en parte. `estadisticaDeConvenios` exige además el alcance **actual** del suceso (`condicionDe` sobre `sucesos.sucesos`): un vínculo cuenta solo si el usuario alcanza el suceso hoy y su foto al corte. El período y los filtros de línea y ramal siguen sobre la foto, así que la cifra es reproducible al corte para un alcance fijo. Lo anota [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md), porque T1-323 no podía tocar este archivo.
