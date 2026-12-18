---
id: T1-358
titulo: Sucesos: un envío retroactivo «a validar» lo aprueba o lo rechaza otro usuario con cargo validador, y solo entonces cumple el reloj a la hora declarada
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-172]
requisitos: [REQ-SUC-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la decisión por delegación de la sesión de revisión sobre la PR #384 (T1-172), 2026-12-18 ([`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»): un envío retroactivo (cargado más de 15 minutos después de la hora declarada) con evidencia asociada no cuenta como cumplido automáticamente; queda «a validar», ni cumplido ni vencido, y el tablero, el estado de situación a un corte y la exportación lo muestran aparte. Sin evidencia, no cumple. Motivo: un archivo subido hoy no prueba cuándo se envió.

Falta quién y cómo lo valida. El hecho relevante se comunica al Concedente y a la CNRT dentro de las 24 h (contrato 24.3.1), con 100 UP por día de demora y 1.000 UP por día sin presentar (anexo IV 5.5): dar por cumplido un envío a una hora que nadie comprobó tiene efecto legal.

## Criterio de aceptación

- **Cargo validador, decidido en la tarea.** Antes de implementar, la tarea elige qué cargo funcional de los del [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md) (`CARGOS` de `@crm/identidad`: por ejemplo `referente_so` o `responsable_concesionario`) valida, con el alcance de línea y ramal del suceso, y lo anota en `plan/decisiones.md` con su fundamento (contrato 24.3.1; SO-001 si aplica). Si ninguno de los cargos existentes sirve y hace falta uno nuevo en `plataforma/identidad`, la tarea pasa a `bloqueada` y se abre la tarea de plataforma (un módulo por tarea).
- **Validar: aprobar o rechazar, con fundamento.** Operación nueva sobre un envío «a validar»: la hace un usuario `concesionario` de la empresa del suceso que ocupa el cargo validador **y no es quien registró el envío** (`registrado_por`) ni quien asoció la evidencia; si no, 403 sin escritura ni auditoría de éxito. Exige un fundamento escrito. Queda auditada (quién, cuándo, decisión, fundamento) y publica un evento (outbox), en la misma transacción.
- **Efecto en el reloj** (contrato 24.3.1): aprobado, el reloj `hecho_relevante` se da por cumplido a la `enviadaEn` declarada; rechazado, se da por cumplido a la hora en que se registró el envío (o queda vencido si para entonces ya lo estaba), como un retroactivo sin evidencia. Lo validado no cambia después (trigger o migración nueva, con test de SQL directo como los de la 0016). El historial queda: el estado «a validar» anterior no se borra.
- **Lo que no se puede validar:** un envío no retroactivo, uno ya validado o uno sin evidencia asociada dan 409 o 422 del catálogo de errores, con test.
- **Se ve en todos lados igual:** el tablero, el estado de situación a un corte y la exportación pasan del «a validar» al estado validado; a un corte anterior a la validación, el envío sigue «a validar».
- **Tests `REQ-SUC-006`:** aprobar mueve el cumplimiento a `enviadaEn`; rechazar lo deja a la hora del registro (y vencido si ya lo estaba); el mismo usuario que registró recibe 403; sin el cargo, 403; otra empresa, 403; doble validación, 409; corte anterior a la validación; auditoría y evento.
- Migración nueva si cambia el esquema. OpenAPI y `modulos/sucesos/SPEC.md` al día. Ningún test existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Decisión por delegación de la sesión de revisión sobre la PR #384 (T1-172), 2026-12-18.
- Contrato 24.3.1; anexo IV 5.5; [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-006).
- Código: `modulos/sucesos/src/aplicacion/comunicaciones.ts` y `src/dominio/comunicaciones.ts` (en `origin/tarea/T1-172` para el estado «a validar»).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana: cambia qué da por cumplido un plazo con multa (contrato 24.3.1), como T1-73 y T1-172.
- Depende de T1-172 (PR #384, abierta), que trae el estado «a validar». Si la #384 se integra con otro nombre de estado o de columna, se usa el de ella.
