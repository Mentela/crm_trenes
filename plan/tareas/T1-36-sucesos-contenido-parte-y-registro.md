---
id: T1-36
titulo: Sucesos: contenido del parte diario y del registro semestral, alerta de día sin parte y reloj de remisión
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-28, T1-30]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: false
---

## Objetivo

Calcular qué entra en el parte diario del día D y en el registro semestral, con la alerta de día sin parte y el reloj de remisión del registro. La plantilla versionada y el envío con constancia a la CNRT son T1-72.

## Criterio de aceptación

- El parte del día D incluye los sucesos con fecha D, los anteriores todavía abiertos, sus ampliaciones y los cortes de vía vigentes; un día sin parte enviado genera una alerta.
- El registro de un semestre (contado desde la TdP) incluye todos los accidentes e incidencias del período con los siete campos por fila; con la misma fecha de corte da el mismo contenido.
- Un reloj avisa antes de la fecha de remisión configurable; alertas y reloj son tareas programadas en `src/worker.ts`.
- El parte y el registro se arman solo con los sucesos dentro del alcance de quien los pide (`filtroDeAlcance` en SQL); sus rutas por id usan `exigir()` sobre el suceso, con un test donde un usuario de otra empresa no ve sucesos ajenos en el contenido.
- Deja REQ-SUC-014 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-72.
- Deja REQ-SUC-018 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-72.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/reportes.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts
- Técnico 8.4.1; SO-PE-001 V.1.5 y formulario /01

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-36, variante autónoma de delta4c-dev:feature): 1) dominio puro `src/dominio/parteYRegistro.ts` con sus tests (semestres desde la TdP, reloj de remisión, días sin parte, contenido del parte, fila del registro, informe conjunto al corte); 2) migración `0015-parte-y-registro.sql` (`envios_a_la_cnrt` y `alertas_de_remision`, inalterables) con su test de base; 3) casos de uso de lectura con `filtroDeAlcance` en SQL y `exigir` en la ruta por id (`src/aplicacion/parteYRegistro.ts`); 4) alertas idempotentes (`src/aplicacion/alertasDeRemision.ts`) y sus tareas en `src/worker.ts`; 5) rutas y esquemas; 6) SPEC.md, evento `sucesos.alerta-de-remision` y `docs/arquitectura.md`.
- Hecho: `GET /sucesos/parte-diario?dia=&linea=` (sucesos del día, anteriores sin cerrar al empezar el día, ampliaciones con hora en el día —inicio de trabajos, normalización, expediente presentado, informe firmado, medida cumplida o verificada, cierre— y cortes de vía vigentes con sus minutos; hasta el fin del día o, si es hoy, hasta ahora), `GET /sucesos/registro-semestral?semestre=&corte=&linea=` (accidentes e incidencias del semestre contado desde la TdP y registrados hasta el corte, con los siete campos por fila y la huella SHA-256; la fecha de remisión) y `GET /sucesos/:id/registro-semestral?corte=` (la fila de un suceso; `exigir` sobre el suceso, 404 fuera del alcance). Tareas `sucesos.partes-diarios-sin-enviar` (`crearTareaDePartesSinEnviar`) y `sucesos.remision-del-registro-semestral` (`crearTareaDeRemisionDelRegistro`), con `concesion.registroSemestral` (días para remitir, 30 por omisión; aviso, 10 días antes) configurable. Tests: `src/dominio/parteYRegistro.test.ts`, `src/db/parteYRegistro.test.ts` y `src/http/parteYRegistro.test.ts` (otra empresa, subcontratista de otro ramal y CNRT; mismo corte, mismo contenido y huella aunque después se firme el informe). REQ-SUC-014 y REQ-SUC-018 quedan `en-curso`: los pasa a `hecho` T1-72.
- Interpretaciones («validar con el asesor»): el parte del día D vence al terminar D+1 (el /01 de ejemplo se emite el día siguiente al que informa); la remisión del registro vence 30 días corridos después del cierre del semestre (el contrato no la fija; configurable); «abiertos» es sin cerrar; las causas presuntas son las del informe de investigación firmado; las medidas adoptadas, las cumplidas.
- Limitación: el contenido sale de los datos vivos; lo que una edición del suceso cambie después del corte (víctimas, daños) se lee como está. Lo fija el archivo emitido con su huella, de T1-72. `envios_a_la_cnrt` no tiene todavía ruta que lo escriba: lo hace el envío con constancia de T1-72, que suma la constancia y la huella del archivo.
- Fuera del módulo (otra tarea): sumar `crearTareaDePartesSinEnviar` y `crearTareaDeRemisionDelRegistro` al registro de `apps/worker` (`apps/worker/src/registro.ts`, cuyo test fija la lista de tareas), como las de T1-27 y T1-30; y pasar `concesion.registroSemestral` desde la configuración de las apps si se quiere otra fecha de remisión.
- Revisión: no había herramienta para lanzar subagentes en esta sesión; la revisión de código y seguridad se hizo en contexto propio con los roles de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`. Corrigió que las alertas miraran a cualquier empresa con sucesos (un operador o subcontratista no remite): ahora solo las obligadas y las que ya remitieron.
- Las fuentes de la demo (`C:/Users/loren/Proyectos/demo_trenes/...`) no están en este entorno: se trabajó con el pliego resumido en `docs/fuentes/hallazgos/06_PETG_p061-158.md` y los requisitos.
