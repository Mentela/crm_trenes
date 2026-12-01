---
id: T1-189
titulo: Sucesos: límites del expediente para una autoridad, sus errores 409 y 503 con test y textos libres que faltan reservar
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-75]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

Lo que dejó abierto la revisión de seguridad de la rama de T1-75 (PR #199, sha 5d677c7). La exportación general (`GET /sucesos/exportacion`) ya tiene `no-store` y un límite de una exportación por proceso (429 con `retry-after`). Quedan tres cosas: el expediente para una autoridad (`POST /sucesos/:id/exportacion`) arma las evidencias en base64 en memoria y no tiene límite de concurrencia ni de tamaño; sus caminos de error 409 (la huella del archivo no coincide con la registrada) y 503 (hay evidencias y no hay almacén) no tienen test; y hay textos libres que la exportación general todavía no reserva.

## Criterio de aceptación

- `POST /sucesos/:id/exportacion` tiene un límite explícito de exportaciones en curso y de tamaño total de las evidencias; al superarlo responde un error del catálogo (`plataforma/nucleo/src/errores.ts`), 429 con `retry-after` o 413, sin armar el paquete. El tope de tamaño sale de la configuración de archivos que ya existe (`ARCHIVOS_TAMANO_MAXIMO_MB` o un múltiplo documentado), no de un número nuevo sin fuente.
- Tests con REQ-SUC-017 en el título para los caminos 409 (huella que no coincide: no sale el paquete y queda auditado el intento) y 503 (evidencias sin almacén).
- Ley 25.326: en la exportación general, sin el rol `datos_reservados`, también salen como «[reservado]» `evidencias_del_suceso.descripcion` y `nombre_de_archivo` y las descripciones libres del suceso y de los daños (verificar los nombres exactos de las columnas en `TEXTOS_LIBRES`, `modulos/sucesos/src/dominio/exportacion.ts`). Con tests, con el rol y sin él.
- Huellas de textos reservados: decidir y dejar escrito en `TEXTOS_LIBRES` si `comunicaciones_del_suceso.huella` y `avisos_del_suceso.huella` salen sin el rol. La opción conservadora es reservarlas también (una huella de un texto de plantilla con un nombre adentro se puede recuperar probando candidatos), salvo que una persona decida que hacen falta para verificar la integridad: en ese caso va a `plan/decisiones.md`.
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #199 (T1-75), punto 5, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- REQ-SUC-016 (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3); estándar de API de delta4c-dev (límites y errores).

## Notas

- Creada por T1-186 (2026-12-01). Humana porque depende de T1-75 (humana, PR #199 abierta) y la ruta existe solo en esa rama: una automática no puede depender de una humana pendiente (T0-30 inst. 9, ADR 0012).
- Reescrita en la misma PR de plan: la rama de T1-75 ya resolvió el límite y el `no-store` de la exportación general, así que la tarea pasa a cubrir lo que dejó abierto la revisión de seguridad de esa rama.
