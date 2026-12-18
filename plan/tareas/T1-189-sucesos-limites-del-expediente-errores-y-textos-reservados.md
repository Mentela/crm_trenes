---
id: T1-189
titulo: Sucesos: límites del expediente para una autoridad, sus errores 409 y 503 con test y textos libres que faltan reservar
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-75]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Lo que dejó abierto la revisión de seguridad de la rama de T1-75 (PR #199, sha 5d677c7). La exportación general (`GET /sucesos/exportacion`) ya tiene `no-store` y un límite de una exportación por proceso (429 con `retry-after`). Quedan tres cosas: el expediente para una autoridad (`POST /sucesos/:id/exportacion`) arma las evidencias en base64 en memoria y no tiene límite de concurrencia ni de tamaño; sus caminos de error 409 (la huella del archivo no coincide con la registrada) y 503 (hay evidencias y no hay almacén) no tienen test; y hay textos libres que la exportación general todavía no reserva.

## Criterio de aceptación

- `POST /sucesos/:id/exportacion` tiene un límite explícito de exportaciones en curso y de tamaño total de las evidencias; al superarlo responde un error del catálogo (`plataforma/nucleo/src/errores.ts`), 429 con `retry-after` o 413, sin armar el paquete. El tope de tamaño sale de la configuración de archivos que ya existe (`ARCHIVOS_TAMANO_MAXIMO_MB` o un múltiplo documentado), no de un número nuevo sin fuente.
- Tests con REQ-SUC-017 en el título para los caminos 409 (huella que no coincide: no sale el paquete y queda auditado el intento) y 503 (evidencias sin almacén).
- Ley 25.326: en la exportación general, sin el rol `datos_reservados`, también salen como «[reservado]» `evidencias_del_suceso.descripcion` y `nombre_de_archivo` y las descripciones libres del suceso y de los daños (verificar los nombres exactos de las columnas en `TEXTOS_LIBRES`, `modulos/sucesos/src/dominio/exportacion.ts`). Con tests, con el rol y sin él.
- Huellas de textos reservados (decidido por delegación, `plan/decisiones.md`, «Aceptadas por delegación», 2026-12-01): las huellas también se reservan. Sin el rol `datos_reservados`, la exportación general no expone la huella individual de cada campo reservado (`comunicaciones_del_suceso.huella`, `avisos_del_suceso.huella` y las de los demás textos que se reserven): salen como «[reservado]», y la integridad se verifica con la huella de la tabla ya redactada en `manifiesto.json`. Una huella de un texto de plantilla con un nombre adentro se puede recuperar probando candidatos. Queda escrito junto a `TEXTOS_LIBRES` y con tests, con el rol (salen las huellas) y sin él (no sale ninguna huella de un campo reservado).
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #199 (T1-75), punto 5, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- REQ-SUC-016 (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3); estándar de API de delta4c-dev (límites y errores).

## Notas

- Creada por T1-186 (2026-12-01). Humana porque depende de T1-75 (humana, PR #199 abierta) y la ruta existe solo en esa rama: una automática no puede depender de una humana pendiente (T0-30 inst. 9, ADR 0012).
- Revisión de la PR #205 (plan), 2026-12-01: suma REQ-SUC-017 al frontmatter (los tests de 409 y 503 son del expediente) y el nombre del archivo pasa a coincidir con el contenido (antes decía «límite de la exportación general», que ya resolvió la rama de T1-75).
- Reescrita en la misma PR de plan: la rama de T1-75 ya resolvió el límite y el `no-store` de la exportación general, así que la tarea pasa a cubrir lo que dejó abierto la revisión de seguridad de esa rama.
- Implementada (2026-12-18), solo en `modulos/sucesos`. Plan seguido (TDD, integración contra PostgreSQL y MinIO reales):
  1. Tests primero: `dominio/exportacion.test.ts` (columnas reservadas) y `http/exportacionReservasYLimites.test.ts` (409, 503, 413, 429 y textos y huellas con el rol y sin él).
  2. Expediente para una autoridad (`aplicacion/exportacion.ts`, `http/exportacion.ts`):
     - Tope de tamaño: `topeDeEvidenciasDelExpediente` = `MULTIPLO_DEL_TOPE_DEL_EXPEDIENTE` (4) × `tamanoMaximoDeArchivo` (el que la API toma de `ARCHIVOS_TAMANO_MAXIMO_MB`; 200 MiB con el valor por omisión). Se suma el `tamano` guardado de cada evidencia dentro de la foto, antes de `exportarEsquema`: 413 `expediente-demasiado-grande` sin escribir nada.
     - 503 `almacen-no-configurado` también antes de armar el paquete, si hay evidencias y la API no tiene almacén (antes se detectaba después de escribir las tablas en la carpeta temporal). Sin evidencias se exporta igual.
     - 409 `evidencia-alterada`: antes de responder queda auditado el intento (`exportar-rechazada` sobre `sucesos.suceso/<id>`, con autoridad, motivo, formato, `incluyeReservados` y el id de la evidencia, nunca su contenido); no se audita `exportar`.
     - Exportaciones en curso: `MAXIMO_DE_EXPEDIENTES_EN_CURSO` = 2 por proceso; la siguiente responde 429 `exportacion-en-curso` con `retry-after: 30`, como la general. Errores con `ErrorDeDominio` del catálogo (`plataforma/nucleo/src/errores.ts` no se tocó).
  3. Exportación general (`dominio/exportacion.ts`): `TEXTOS_LIBRES` suma `evidencias_del_suceso` (`descripcion`, `nombre_de_archivo`), `sucesos` (`otros_datos`, `descarte_de_hecho_relevante`), `relojes_del_suceso.fundamento_del_descarte` (el mismo fundamento queda en el reloj; lo encontró el test), `danos_de_terceros.descripcion` y `bienes_afectados_del_dano.descripcion`. `HUELLAS_DE_TEXTOS_RESERVADOS`: `comunicaciones_del_suceso.huella`, `avisos_del_suceso.huella` y `validaciones_de_difusion.huella` (la del mismo texto que el aviso). `COLUMNAS_RESERVADAS` junta las dos y es la que aplica la exportación. La huella de una evidencia (de su archivo) y la de la planilla de costos del daño (de los costos, no de la descripción) siguen saliendo.
  4. El test existente de `TEXTOS_LIBRES` (`dominio/exportacion.test.ts`) cambió su lista esperada porque esta tarea amplía la lista: es un `toEqual` exacto, así que el cambio lo hace más estricto, no más débil.
- REQ-SUC-017 sigue `en-curso`: su criterio incluye el historial de auditoría en el expediente, que suma T1-188. REQ-SUC-016 ya estaba `hecho`.
- Quedan fuera, para otra tarea si se decide: `sucesos.magnitud` (jsonb con un `detalle` libre), `sucesos.no_aplica` (fundamentos en jsonb), `medidas_del_suceso.descripcion`, `normalizaciones_del_suceso.fundamento_sin_precaucion` e `informes_de_investigacion.fundamento_sin_medidas` (cuya huella firmada también habría que reservar). Son textos técnicos, pero se escriben a mano.
- Revisión: la sesión no tenía herramienta de subagentes, así que la revisión de `delta4c-dev:revision` (código y seguridad) la hizo el mismo agente sobre el diff; sin hallazgos críticos ni altos. Conviene que la revisión adversarial de la sesión principal la repita.
