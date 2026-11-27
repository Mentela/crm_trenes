---
id: T1-51
titulo: Ambiente: inspecciones y monitoreo, desvíos y acciones correctivas con verificación de eficacia
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-48]
requisitos: [REQ-AMB-009, REQ-AMB-013]
requiere_humano: false
---

## Objetivo

Registrar las inspecciones y el monitoreo ambiental y social, y los desvíos que abren con sus acciones correctivas hasta verificar su eficacia.

## Criterio de aceptación

- Cada inspección registra fecha, responsable, ubicación (ramal y km, obra u obrador), ámbito, aspecto de un catálogo versionado, resultado y evidencias con huella; se filtra por contratista (legajos de T1-48).
- Un resultado «no conforme» abre un desvío.
- Una acción correctiva no se crea sin desvío, análisis de causa, responsable y fecha; no pasa a «implementada» sin evidencia ni a «cerrada» sin verificación de eficacia; «no eficaz» la reabre; vencida sin implementar genera una alerta.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la inspección, el desvío o la acción correctiva y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la inspección, el desvío o la acción correctiva.
- Pasa REQ-AMB-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.3.1, 19.3.2, 19.6.3 y 19.6.4; técnico 17.1.2 y 25.4.1.4.1.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Plan (T1-51, sesión autónoma): migración `0007-inspecciones-y-desvios.sql` (catálogo versionado de aspectos, inspecciones con evidencias, desvíos, acciones correctivas con rondas, evidencias, verificaciones y avisos; triggers de inalterabilidad y de respaldo de los estados); dominio `inspecciones.ts` y `accionesCorrectivas.ts`; casos de uso `inspecciones.ts`, `desvios.ts`, `accionesCorrectivas.ts` y `evidencias.ts`; rutas `http/inspecciones.ts`; tarea `ambiente.accion-correctiva-vencida` (`47 * * * *`); eventos en `contratos.ts` y `SPEC.md`. TDD con tests de dominio, de la base (`db/inspecciones.test.ts`) y de las rutas contra PostgreSQL y S3 reales (`http/inspecciones.test.ts`).
- Hecho: una inspección registra fecha, responsable, ramal y km (en el eje a la fecha) con sitio traza, obra u obrador, ámbito, aspecto del catálogo vigente a su fecha (versión guardada), resultado, observaciones y al menos una evidencia con huella en el almacén; se vincula al legajo ambiental del contratista (de la empresa y del alcance del usuario) y se filtra por él. Un «no conforme» abre el desvío en la misma transacción. La acción correctiva exige desvío de la empresa y del alcance, análisis de causa, descripción, responsable y fecha de implementación; pasa a «implementada» solo con evidencia de la ronda y a «cerrada» solo con verificación eficaz (fecha, autor y resultado); «no eficaz» la reabre en la ronda siguiente; la vencida sin implementar avisa una vez por fecha. La edición de la inspección exige el alcance sobre la ubicación nueva, y el desvío y sus acciones la siguen. Los listados filtran el alcance en SQL; un usuario de otra empresa recibe 404 en cada ruta por id.
- Interpretaciones propias (validar con el asesor): la evidencia es obligatoria en toda inspección; el «no conforme» exige describir lo encontrado, que es la descripción del desvío; el desvío se cierra cuando tiene al menos una acción y todas están cerradas; el «no eficaz» exige explicar por qué.
- Fuera de alcance: pantallas (el criterio no las pide) y el montaje en `apps/api` y `apps/worker` (el módulo todavía no está montado ahí). El libro de obra (módulo OBR) toma la inspección de una obra del evento `ambiente.inspeccion-ambiental-registrada`. Se agregaron a las listas esperadas de `http/plugin.test.ts` y `http/documentos.test.ts` las rutas y la tarea nuevas (sin quitar nada).
- Revisión: la sesión no tenía herramienta de subagentes; la revisión de código y seguridad se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff. Hallazgo corregido: el legajo vinculado tiene que estar también en el alcance del usuario, no solo ser de su empresa (test «el legajo del contratista tiene que estar en el alcance de quien inspecciona»).
