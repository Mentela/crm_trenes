---
id: T1-30
titulo: Sucesos: informe de investigación, medidas correctivas con eficacia y cierre del suceso
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24]
requisitos: [REQ-SUC-009, REQ-SUC-013]
requiere_humano: false
---

## Objetivo

Registrar la investigación del suceso y sus medidas correctivas hasta verificar su eficacia, y cerrar el suceso solo cuando se cumple lo que pide el técnico 8.3.

## Criterio de aceptación

- Un suceso no se cierra sin un informe de investigación firmado con al menos una causa y una medida con responsable y fecha, o el fundamento de por qué no hacen falta.
- Cada medida tiene origen (investigación propia, CNRT, JST u otra), responsable y vencimiento; no pasa a «cumplida» sin evidencia ni a «verificada» sin la evaluación de eficacia.
- Una medida vencida sin cumplir genera una alerta (tarea programada exportada en `src/worker.ts`).
- Rutas con `config.permiso` y OpenAPI.
- Toda ruta que cuelga de un suceso (por su id o por el id de un informe de investigación o una medida) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar el informe de investigación o una medida de ese suceso, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- Técnico 8.2 y 8.3.3 a 8.3.5; contrato 7.6.3.1 y 7.6.4.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-30, modo autónomo): dominio puro con tests (`src/dominio/investigacion.ts`: firma del informe, alta, cumplimiento y verificación de la medida, vencimiento y cierre), migración `0012-investigacion-y-medidas.sql` (informe, medidas con informe y versión, alertas de medida, cierre del suceso, con triggers que la base hace cumplir), casos de uso (`src/aplicacion/investigacion.ts` y `medidas.ts`), rutas con `config.permiso` y OpenAPI (`src/http/investigacion.ts`), tarea programada exportada en `src/worker.ts` y test de integración con PostgreSQL y MinIO reales (`src/http/investigacion.test.ts`).
- Hecho: informe de investigación uno por suceso, editable con `version` hasta firmarlo; la firma exige al menos una causa y medidas de la investigación (con responsable y vencimiento) o el fundamento de que no hacen falta, guarda la huella SHA-256 de lo firmado y lo deja inalterable. Medidas con origen investigación (cronograma del informe, mientras no está firmado), CNRT, JST u otra autoridad (nombrada); evidencia adjunta por `POST /sucesos/medidas/:id/evidencias` (reusa `registrarEvidencia` con `medidaId`); «cumplida» solo con evidencia, «verificada» solo con evaluación de eficacia; la base exige lo mismo y no deja reescribir lo pedido ni retroceder el estado. Alerta de medida vencida sin cumplir, una por medida: `crearTareaDeMedidasVencidas` (`sucesos.medidas-vencidas`, 0:07 y 12:07 de Argentina). Cierre del suceso (`POST /sucesos/:id/cierre`): solo normalizado, con el informe firmado y el expediente presentado y completo para el cierre (`faltantesDelExpediente(…, "cierre")`, que ya exige el informe conjunto final con operador y la constancia de escribano); cerrado no cambia más (trigger, y 409 en la edición y el descarte del hecho relevante). Eventos nuevos documentados en SPEC.md.
- Decisiones: el informe lo firma un usuario `concesionario` de la empresa del suceso, como las firmas del expediente hoy; exigir un cargo funcional para firmarlo queda con T1-91. Cerrar no exige que las medidas estén verificadas (pueden durar meses): siguen con su seguimiento y su alerta después del cierre, y las de una autoridad se registran también con el suceso cerrado. El estado `en_investigacion` no se usa: el cierre parte de `normalizado`.
- Pendiente fuera del módulo: registrar `crearTareaDeMedidasVencidas` en `apps/worker` (su test fija la lista de tareas), como pasó con la de los relojes del suceso en T1-27.
- Revisión: no había herramienta de subagentes en la sesión; la revisión de código y seguridad de `delta4c-dev:revision` se hizo leyendo los roles de `agents/revisor-codigo.md` y `revisor-seguridad.md` sobre el diff (ver la PR).

- Tests existentes: `src/http/plugin.test.ts` fija la lista completa de rutas del plugin; se le sumaron las 14 rutas nuevas con su permiso (la lista sigue exacta). `src/db/expediente.test.ts` inserta una medida de la investigación sin informe: por eso la base exige solo que una medida con informe sea de la investigación (`informe_solo_de_la_investigacion`), y que la de la investigación tenga su informe lo exige el caso de uso.
- Verificación: `pnpm verificar` en verde (330 archivos, 3119 tests).
