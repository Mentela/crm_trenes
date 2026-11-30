---
id: T1-141
titulo: Sucesos: estadística de convenios y estado de situación reproducibles al corte
etapa: 1
modulo: modulos/sucesos
estado: lista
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
