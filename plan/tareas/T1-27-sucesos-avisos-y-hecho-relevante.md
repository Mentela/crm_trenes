---
id: T1-27
titulo: Sucesos: avisos derivados a los contactos de la jurisdicción, reloj del hecho relevante y difusión validada
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-22]
requisitos: [REQ-SUC-003, REQ-SUC-006, REQ-SUC-023, REQ-SUC-025]
requiere_humano: false
---

## Objetivo

Registrar los avisos que deriva cada suceso, a los contactos de emergencia de su jurisdicción (por `ConsultasDeRed`), con su constancia; abrir y descartar el reloj del hecho relevante; y exigir la validación de Seguridad Operacional antes de una comunicación externa que no sea a una autoridad. El texto y el envío de la comunicación del hecho relevante con efecto ante el Concedente y la CNRT son T1-73.

## Criterio de aceptación

- Cada aviso queda con destinatario, hora, canal y constancia (huella del texto); el suceso publica el evento que usa el boletín de novedades de BOL (etapa 2).
- Dado un ramal y un km, se obtienen los contactos de emergencias de esa jurisdicción, los del centro de control y la guardia legal, y los recursos de auxilio con base y estado; uno fuera de servicio no se ofrece como disponible.
- Un suceso con motivo de hecho relevante abre el reloj de 24 h; descartarlo exige fundamento, que queda en la auditoría.
- Ningún evento ni envío a terceros lleva datos personales reservados (test sobre el contenido publicado).
- Rutas de avisos, contactos y recursos con `config.permiso`; la tarea programada que avisa a las 18 h se exporta en `src/worker.ts`.
- Toda ruta que cuelga de un suceso (por su id o por el id de un aviso) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar un aviso de ese suceso o descartar su hecho relevante, y no ven nada de ese suceso en los listados. Los contactos y recursos de auxilio se filtran por la línea y el ramal del alcance.
- Pasa REQ-SUC-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.
- Deja REQ-SUC-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/alertas.ts
- Contrato 7.6.1 y 24.3.1; técnico 8.1.7; SO-001 IV.3.1.3, IV.3.1.4 y IV.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).

### Plan (T1-27, modo autónomo)

1. Migración `0009-avisos-contactos-y-recursos.sql`: `avisos_del_suceso` solo con avisos enviados e inalterables (constancia obligatoria y `validacion_id`), `validaciones_de_difusion`, `contactos_de_emergencia`, `recursos_de_auxilio` y `alertas_de_reloj_del_suceso`, con los triggers de inalterabilidad y conservación del esquema.
2. Dominio puro con tests: `dominio/avisos.ts` (huella, canales, qué destinos exigen validación, búsqueda de datos reservados en el texto), `dominio/emergencias.ts` (contactos por jurisdicción y recursos por km), descarte con fundamento en `hechoRelevante.ts` y alerta de los relojes de 24 h en `relojes.ts`.
3. Casos de uso: `aplicacion/avisos.ts` (derivación con `ConsultasDeRed.jurisdiccion`, registro, lectura, listado y validación de la difusión), `aplicacion/hechoRelevante.ts` (descarte), `aplicacion/emergencias.ts` (contactos, recursos y consulta por ramal y km) y `aplicacion/alertasDeRelojes.ts` (tarea de las 18 h).
4. Rutas con `config.permiso` en `http/avisos.ts` y esquemas en `http/esquemasDeAvisos.ts`; eventos en `contratos.ts` y `SPEC.md`.
5. Tests de integración contra la base (`http/avisos.test.ts`, `http/emergencias.test.ts`) con el alcance (otra empresa y otro ramal: 404 y nada en los listados).

### Qué se hizo

- Avisos (REQ-SUC-003): `GET /sucesos/:id/avisos` deriva los avisos del suceso guardado y de la jurisdicción del ramal y km a la fecha del suceso (`ConsultasDeRed.jurisdiccion`), con los contactos de emergencias de esa jurisdicción y la guardia legal del ramal; el personal herido y la pérdida de carga entran por la consulta (no están en el suceso). `POST /sucesos/:id/avisos` registra un aviso derivado con destinatario, canal, hora y huella SHA-256 del texto (el texto no se guarda) y publica `sucesos.aviso-registrado` para BOL, sin destinatario, texto ni huella. El aviso del hecho relevante no se registra acá: es la comunicación de T1-73 (422).
- Difusión validada (REQ-SUC-025): un aviso a un destino externo que no es autoridad (ámbitos `operador` y `seguro`) cita la validación de Seguridad Operacional de ese mismo texto y destino (`POST /sucesos/:id/validaciones-de-difusion`, auditada). Mientras no haya roles funcionales (ADR 0013, Propuesta) valida un usuario `concesionario` de la empresa del suceso, como las firmas del expediente. Ni la validación ni esos avisos aceptan un texto con el nombre, documento, legajo o contacto de las personas del suceso o de los agentes con pedido de informe; el test revisa todo lo publicado del suceso.
- Hecho relevante (REQ-SUC-006, queda `en-curso` para T1-73): el reloj de 24 h ya lo abría el alta (T1-22); `POST /sucesos/:id/hecho-relevante/descarte` exige un fundamento de 20 caracteres o más y la versión del suceso, lo guarda en el suceso, el reloj y la auditoría, y publica `sucesos.hecho-relevante-descartado` sin el fundamento. Una edición posterior no reabre el reloj.
- Contactos y recursos (REQ-SUC-023): altas, ediciones con `version`, listados y `GET /sucesos/emergencias?linea&ramal&km`, todo filtrado en SQL por empresa, línea y ramal del alcance. Un recurso en uso o fuera de servicio va en `noDisponibles`, nunca en `disponibles`.
- Tarea de las 18 h: `crearTareaDeRelojesDelSuceso` de `src/worker.ts` (`sucesos.relojes-del-suceso`, cada 5 minutos) avisa los relojes de 24 h abiertos (restitución, restablecimiento y hecho relevante) a la hora 18 y al vencer, una sola vez por reloj y estado (`sucesos.alerta-de-reloj`).
- Pendiente fuera del módulo: la tarea se exporta aparte de `crearTareasDeSucesos` porque `apps/worker/src/composicion.test.ts` fija la lista de tareas de la etapa 1; sumarla a `apps/worker/src/registro.ts` (y a esa lista) es una tarea de `apps/worker` que hay que abrir.
- La revisión con subagentes no se pudo lanzar en esta sesión (no hay herramienta de subagentes); se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff. A considerar: la comparación con los datos reservados devuelve un 422 genérico (no repite el dato), pero quien escribe en el suceso podría probar nombres; el riesgo es bajo porque ya tiene alcance de escritura sobre el suceso.
