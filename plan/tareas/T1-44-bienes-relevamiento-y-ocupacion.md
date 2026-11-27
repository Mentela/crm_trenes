---
id: T1-44
titulo: Bienes: relevamiento de existencia y estado con reloj de 120 días y ocupación de los inmuebles
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-42]
requisitos: [REQ-BIE-003, REQ-BIE-004]
requiere_humano: false
---

## Objetivo

Registrar el relevamiento de cada bien transferido y la ocupación de los inmuebles, con el reloj del informe conjunto. El cierre del informe conjunto con efecto ante el Concedente es T1-76.

## Criterio de aceptación

- Cada bien transferido tiene existencia (verificada, faltante o no relevada), estado físico y jurídico, contratos y gravámenes, fecha y responsable del relevamiento.
- Un reloj vence a los 120 días de la firma del contrato y avisa 30 días antes (tarea programada en `src/worker.ts`).
- Cada inmueble queda libre u ocupado; una ocupación no se guarda sin zona (polígono o tramo de ramal y km) y carácter; la identidad del ocupante es opcional y reservada. Se pueden cargar, pero **ninguna ruta de esta tarea los devuelve** a ningún rol (tampoco al concesionario): viven en tablas propias marcadas `reservado` en la migración (T1-56 las deja fuera de las exportaciones) y las rutas de consulta y los listados no las leen. Test: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta. Su lectura auditada es T1-88. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256.
- Rutas con `config.permiso` y OpenAPI. Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el relevamiento o la ocupación (a través de su bien) y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el relevamiento o la ocupación (a través de su bien).
- Deja REQ-BIE-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-76.
- Deja REQ-BIE-004 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-88 (la lectura por roles autorizados).

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 5.2.1 inc. 1, 6.1.1 a 6.1.6; PBCG 3.2.2.2
- PBCP anexo 2 de cada línea (usurpaciones)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la identidad del ocupante no sale por ninguna ruta automática; su lectura queda en T1-88.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la auditoría no copia el valor y REQ-BIE-004 lo cierra T1-88.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).
- Plan (T1-44, sesión autónoma):
  1. Migración `0004-relevamiento-y-ocupacion.sql`: `bienes.relevamientos` (uno por bien, con `empresa_id` y clave foránea compuesta al bien; se autoriza por la línea y el ramal actuales del bien), `bienes.ocupaciones` (`empresa_id`, `linea`, `ramal` propios con índice; zona por polígono o por tramo de ramal y km; carácter), `bienes.ocupantes` (identidad del ocupante, tabla con el comentario `reservado`) y `bienes.avisos_informe_conjunto` (un aviso por empresa, línea y estado). Ninguna se borra.
  2. Dominio puro: `dominio/relevamiento.ts` (existencia, estados, contratos y gravámenes, fecha y responsable; reloj de 120 días desde la firma con aviso 30 días antes sobre `@crm/plazos`) y `dominio/ocupacion.ts` (zona, carácter, estado libre u ocupado del inmueble).
  3. Casos de uso en `aplicacion/relevamientos.ts`, `aplicacion/ocupaciones.ts` y `aplicacion/informeConjunto.ts` (tarea del reloj), con `exigir` a través del bien y `filtroDeAlcance` en SQL; la identidad del ocupante solo se escribe y se audita por id.
  4. Rutas `/bienes/relevamientos` y `/bienes/ocupaciones` (alta, lectura, edición y listado) y `GET /bienes/inventario/:id/ocupacion`; `crearTareasDeBienes({ firmaDelContrato })` en `src/worker.ts`.
  5. Tests de integración por criterio, con REQ-BIE-003 y REQ-BIE-004 en el título.
- Hecho (T1-44): migración `0004-relevamiento-y-ocupacion.sql` (relevamientos, ocupaciones con línea y ramal propios, `ocupantes` marcada `reservado`, avisos del informe conjunto; nada se borra), dominio (`relevamiento.ts`, `ocupacion.ts`), casos de uso (`relevamientos.ts`, `ocupaciones.ts`, `informeConjunto.ts`, `comun.ts`), nueve rutas con `config.permiso` y OpenAPI, y `crearTareasDeBienes({ firmaDelContrato })` en `src/worker.ts`. Tests de integración con REQ-BIE-003 y REQ-BIE-004 en el título; los dos requisitos quedan `en-curso` (los cierran T1-76 y T1-88).
- Decisiones: un relevamiento por bien transferido, editable con `version` y auditado con antes y después (el informe cerrado y versionado es T1-76). El estado libre u ocupado del inmueble se deriva (ocupado con alguna ocupación sin liberar; libre si no y está verificado o se liberaron todas). La línea y el ramal de una ocupación son los de su tramo, o los del inmueble si la zona es solo un polígono; la autorización mira el inmueble y esa ubicación. El alta exige que la empresa del usuario sea la del bien (si no, 404). La auditoría de la identidad del ocupante guarda solo el id de la ocupación. El 404 de un registro de otro alcance no nombra su bien.
- Pendiente fuera del módulo: `apps/worker/src/registro.ts` todavía no registra las tareas de ningún módulo; hace falta una tarea que monte `crearTareasDeBienes({ firmaDelContrato })` con la fecha de firma de la configuración de la app. Si un inmueble cambia de ramal, el ramal de sus ocupaciones por polígono queda el de cuando se cargaron (la autorización igual pasa por el inmueble).
- Se extendieron (sin aflojar) dos tests que enumeran todo lo del módulo: las rutas con su permiso (`http/plugin.test.ts`) y los índices y columnas de alcance (`db/migraciones.test.ts`).
- La revisión se hizo en esta sesión con los criterios de los roles `revisor-codigo` y `revisor-seguridad` (la sesión no tiene herramienta para lanzar subagentes); el único hallazgo (el 404 de un relevamiento o una ocupación ajenos nombraba el id del bien) se corrigió con test.
