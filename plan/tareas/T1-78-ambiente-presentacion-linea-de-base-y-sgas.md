---
id: T1-78
titulo: Ambiente: presentación de la línea de base y del SGAS a la AC con constancia
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-50, T1-51, T1-52, T1-53, T1-54, T1-55]
requisitos: [REQ-AMB-003, REQ-AMB-004]
requiere_humano: true
---

## Objetivo

Armar y presentar a la AC la versión congelada de la línea de base (T1-47) y la versión del SGAS (T1-48), con fecha y constancia. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- La presentación de la línea de base queda con fecha y constancia (huella del paquete con puntos, pasivos y fotos) y cumple su reloj.
- La presentación del SGAS queda con fecha y constancia y cumple su reloj.
- Pasa REQ-AMB-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-47), con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-004 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-48), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.1, 19.4.1 a 19.4.3 y 19.6.1; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Plan (T1-78): una tabla `presentaciones_ac` (migración `0011-presentaciones-a-la-ac.sql`), una fila inalterable por versión de la línea de base o del SGAS, con `presentada_en`, `medio`, `referencia` (la constancia: número de nota o expediente), la huella de lo presentado y el acuse de recibo opcional con huella en el almacén. La versión guarda `presentada_en` en la misma transacción (y la de la línea de base pasa a `presentada`), así que los relojes de la TdP que ya existían (T1-47 y T1-48) se cumplen sin tocarlos. Reglas puras en `src/dominio/presentaciones.ts`; casos de uso `presentarVersion` (versiones.ts) y `presentarVersionDelSgas` (sgas.ts), con lo común en `src/aplicacion/presentaciones.ts`; rutas `POST /ambiente/linea-de-base/versiones/:id/presentacion` y `POST /ambiente/sgas/versiones/:id/presentacion` en `src/http/presentaciones.ts`. Sin pantallas: la tarea no las pide y el módulo no tiene pantallas de versiones.
- Hecho: la presentación exige fecha y hora con zona (no futura; en la línea de base, no anterior al congelamiento), medio del catálogo y constancia; una vez por versión (409 `version-ya-presentada`), solo la última (409 `version-reemplazada`) y, en la línea de base, solo una `congelada` (409 `version-ya-resuelta`). La lectura de cada versión muestra `presentacion` con `aTiempo` (antes de la TdP). Audita `presentar` y publica `ambiente.linea-de-base-presentada-a-la-ac` y `ambiente.sgas-presentado-a-la-ac` (documentados en SPEC.md). El acto de la AC ya no puede tener fecha anterior a la presentación. La base rechaza modificar o borrar una presentación, una versión `presentada` sin fecha y cambiar `presentada_en` una vez fijado. La exportación de REQ-AMB-021 incluye la tabla nueva con el filtro de las de toda la línea.
- Medios de presentación (`mesa_de_entradas`, `expediente_electronico`, `correo_electronico`): catálogo propio, «Interpretación: validar con el asesor». Se reutiliza el permiso `escribir` de cada versión; un permiso propio para presentar (si lo quieren separar del alta) tocaría el catálogo de roles de otro módulo y queda para otra tarea.
- `requiere_humano: true`: lo registrado tiene efecto ante la autoridad; la PR la aprueba una persona.
- Verificación: tests `src/dominio/presentaciones.test.ts`, `src/db/presentaciones.test.ts` y `src/http/presentaciones.test.ts` (REQ-AMB-003 y REQ-AMB-004 en el título) y `pnpm verificar` en verde.
