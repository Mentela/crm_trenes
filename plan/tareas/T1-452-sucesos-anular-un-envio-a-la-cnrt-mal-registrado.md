---
id: T1-452
titulo: Sucesos: anular un envío a la CNRT mal registrado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-72]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) guarda el envío del parte y del registro a la CNRT, y con eso la remisión queda cumplida y la alerta se apaga. Un envío cargado por error, o que rebotó, no se puede anular: el período figura como presentado sin estarlo.

## Criterio de aceptación

- Con permiso y alcance sobre todas las empresas de la línea, una persona anula un envío con motivo obligatorio (422 si falta). El envío no se borra: queda quién lo anuló, cuándo y por qué.
- Sin otro envío que valga, la remisión del período vuelve a pendiente o vencida y la alerta se enciende de nuevo, también si el plazo ya pasó.
- Anular dos veces el mismo envío responde 409. Anular mientras otra persona lo valida no deja las dos cosas.
- El historial y la exportación muestran el envío y su anulación. Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 8.4.1; contrato 24; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** plazos y presentaciones ante la autoridad. Prioridad media.
- Pedida por la sesión de revisión en la PR #454, 2026-12-24.

### Qué se hizo (2026-12-25)

- **Ruta.** `POST /sucesos/envios-a-la-cnrt/:id/anulacion` con `motivo` (de 20 a 2.000 caracteres; 422 si falta o es más corto) y, si el envío ya tiene una decisión, `validacionId`. La anulación, su auditoría y su evento (`sucesos.envio-a-la-cnrt-anulado`) van en la misma transacción.
- **Qué queda.** Una fila en la tabla nueva `anulaciones_de_envio_a_la_cnrt` (migración 0032), inalterable, con quién, cuándo y por qué. El envío no cambia: sigue en el historial del documento con su acuse y su decisión.
- **Quién puede.** El mismo que emite: el concesionario de la empresa del documento, con la línea entera y todas las empresas. También la persona que lo registró. A diferencia de validar, anular nunca mejora cómo está el período: solo lo deja igual o peor. Exigir otra persona dejaría figurando como presentado algo que no lo está.
- **Contra una validación simultánea.** Entra la primera y la otra recibe 409. Un envío ya decidido se puede anular (un correo aprobado puede haber rebotado), pero solo nombrando esa decisión, así nadie la deja sin efecto sin saberlo. La base lo exige también con triggers.
- **Rechazos.** Anular un envío rechazado no borra el rechazo: otro cargado tarde del mismo período sigue sin quedar a validar. Si no, anular y volver a cargar daría otra oportunidad con otro Jefe de UP.
- **Alertas.** Se dan de nuevo una vez por estado y anulación, también si ya se habían dado antes del envío, y la del parte también para un día más viejo que los siete que mira. Salen en la próxima corrida de la tarea (el parte, 0:23 y 12:23; el registro, 6:37), no en el momento de anular. El evento lleva `anulacionId` solo en ese caso.
- **Volver a registrar.** El mismo envío (documento, hora, canal y destinatario) se admite de nuevo si el anterior está anulado. Cuenta como cargado a esa hora.
- **Datos personales.** El motivo y quién anuló son reservados: no salen en la exportación, en la auditoría va solo el largo del motivo (y quién, como actor) y la CNRT ve que se anuló y cuándo, pero no por qué ni quién.
- **Asserts cambiados en tests existentes.** Uno: la lista exacta de rutas de `src/http/plugin.test.ts` exigía las ocho de T1-72 y ahora exige también la de anulación. En `src/dominio/remisionALaCnrt.test.ts` cambia solo el dato que arma un envío (suma `anulado: false`).

### Qué queda sin cumplir o sin probar

- **Pantalla.** La API está; la pantalla de T1-451 tiene que mostrar `anulacion` y, para anular un envío ya decidido, mandar `validacion.id` en `validacionId`.
- **Una anulación por error no se deshace.** Hay que registrar el envío otra vez. Si ya pasó el plazo, queda a validar (con su archivo y la hora declarada en plazo) o cumplido tarde.
- **Avisar a la CNRT.** Anular no le manda nada: solo cambia lo que ve en el sistema.
- La revisión de código y de seguridad se hizo en la misma sesión con los roles de `delta4c-dev`, porque no había herramienta para lanzar subagentes: no fue en contexto limpio.
- `pnpm verificar` se corrió por pasos; los tests, solo los de `modulos/sucesos`. La corrida completa con cobertura queda para el CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** una persona puede anular, con motivo, un envío del parte diario o del registro semestral a la CNRT; el envío queda en el historial, deja de contar como presentado y la alerta se vuelve a dar.
- **Por qué es sensible:** cambia si un período figura como presentado ante la autoridad. La demora del registro semestral se multa por día (anexo IV 5.5) y un documento no presentado es un incumplimiento (contrato 24).
- **Qué mirar:** ¿se acepta que anule cualquier usuario del concesionario que pueda emitir, sin pedirle un cargo, incluso quien registró el envío y aunque un Jefe de UP ya lo haya aprobado? ¿Está bien que la CNRT vea que un envío se anuló y cuándo, pero no el motivo ni quién? ¿Y que un rechazo siga contando aunque se anule el envío rechazado?
- **Si está mal:** se pide una tarea que exija un cargo u otra persona para anular, o que muestre el motivo a la CNRT; las anulaciones ya hechas quedan y un envío anulado por error se registra de nuevo.
