---
id: T1-358
titulo: Sucesos: un envío retroactivo «a validar» lo aprueba o lo rechaza otro usuario con cargo validador, y solo entonces cumple el reloj a la hora declarada
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-172]
requisitos: [REQ-SUC-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la decisión por delegación de la sesión de revisión sobre la PR #384 (T1-172), 2026-12-18 ([`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»): un envío retroactivo (cargado más de 15 minutos después de la hora declarada) con evidencia asociada no cuenta como cumplido automáticamente; queda «a validar», ni cumplido ni vencido, y el tablero, el estado de situación a un corte y la exportación lo muestran aparte. Sin evidencia, no cumple a la hora declarada: cuenta a la hora del registro (o queda vencido si ya lo estaba). Motivo: un archivo subido hoy no prueba cuándo se envió.

Falta quién y cómo lo valida. El hecho relevante se comunica al Concedente y a la CNRT dentro de las 24 h (contrato 24.3.1), con 100 UP por día de demora y 1.000 UP por día sin presentar (anexo IV 5.5): dar por cumplido un envío a una hora que nadie comprobó tiene efecto legal.

## Criterio de aceptación

- **Cargo validador** (decidido por delegación, 2026-12-18, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»): valida quien ocupa el cargo `jefe_up` en la línea y el ramal del suceso, el mismo que firma la planilla SO-PE-001/04 (T1-240), comprobado con `validarQuienFirma("jefe_up", …)` de `modulos/sucesos/src/dominio/expediente.ts` (ADR 0013, opción A; contrato 24.3.1). No hace falta un cargo nuevo en `plataforma/identidad`.
- **Validar: aprobar o rechazar, con fundamento.** Operación nueva sobre un envío «a validar»: la hace un usuario `concesionario` de la empresa del suceso que ocupa el cargo validador; si no, 403 sin escritura ni auditoría de éxito. Exige un fundamento escrito. Queda auditada (quién, cuándo, decisión, fundamento) y publica un evento (outbox), en la misma transacción. Si el envío es de otra empresa, 404 (no 403), para no revelar que existe.
- **Separación de funciones** (decisión por delegación del 2026-12-18, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», «Quién valida un envío retroactivo «a validar» y cuándo cumple el reloj»; la motiva el efecto legal del plazo del hecho relevante, contrato 24.3.1, con multa del anexo IV 5.5): el validador no puede ser quien registró el envío (`registrado_por`), ni quien cargó la evidencia (`cargada_por`), ni ningún `asociada_por` de las evidencias asociadas al envío; si lo es, 403 sin escritura. **Concurrencia:** dos validaciones a la vez del mismo envío dan una sola decisión (la otra, 409), con test que las lanza en paralelo.
- **Efecto en el reloj** (contrato 24.3.1): el suceso cumple el reloj `hecho_relevante` recién cuando **cada** destino exigido (Concedente y CNRT) tiene un envío válido, y a la hora del último de ellos. Válido es un envío no retroactivo, uno retroactivo ya aprobado, o uno retroactivo cuya hora de **registro** ya cae dentro del plazo de 24 h (cuenta a la hora del registro, sin «a validar»; decisión del 2026-12-18 en `plan/decisiones.md`, «Envío retroactivo registrado dentro del plazo»); un solo envío aprobado no alcanza si falta otro destino. Un retroactivo aprobado cuenta a su `enviadaEn` declarada; rechazado, cuenta a la hora en que se registró (o queda vencido si para entonces ya lo estaba), como un retroactivo sin evidencia. Lo validado no cambia después (trigger o migración nueva, con test de SQL directo como los de la 0016). El historial queda: el estado «a validar» anterior no se borra.
- **Sin plazo para validar:** no se fija uno (el pliego no lo da). Mientras nadie decide, el envío queda «a validar» y se muestra aparte; queda como pendiente para la persona al cierre ([`plan/handoff-cierre.md`](../handoff-cierre.md), sección e).
- **Lo que no se puede validar:** un envío no retroactivo, uno ya validado o uno sin evidencia asociada dan 409 o 422 del catálogo de errores, con test.
- **Se ve en todos lados igual:** el tablero, el estado de situación a un corte y la exportación pasan del «a validar» al estado validado; a un corte anterior a la validación, el envío sigue «a validar».
- **Tests `REQ-SUC-006`:** aprobar mueve el cumplimiento a `enviadaEn`; rechazar lo deja a la hora del registro (y vencido si ya lo estaba); quien registró el envío, quien cargó la evidencia y quien la asoció reciben 403; sin el cargo `jefe_up` en la línea y el ramal, 403; otra empresa, 404; doble validación, 409, y dos a la vez, una sola decisión; con un destino aprobado y otro sin envío válido, el reloj no cumple; corte anterior a la validación; auditoría y evento.
- Migración nueva si cambia el esquema. OpenAPI y `modulos/sucesos/SPEC.md` al día. Ningún test existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Decisión por delegación de la sesión de revisión sobre la PR #384 (T1-172), 2026-12-18.
- Contrato 24.3.1; anexo IV 5.5; [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-006).
- Código: `modulos/sucesos/src/aplicacion/comunicaciones.ts` y `src/dominio/comunicaciones.ts` (`cumplimientoDelEnvio`, `validarCambiaElPlazo`), y la migración `db/migraciones/0029-cumplimiento-a-validar.sql`, integrados con la #384.

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana: cambia qué da por cumplido un plazo con multa (contrato 24.3.1), como T1-73 y T1-172.
- **Revisión de la #390 (2026-12-18), resuelta por delegación:** cargo validador `jefe_up` (el de la /04), separación de funciones con `cargada_por` y `asociada_por`, reloj por cada destino exigido, 404 para otra empresa y sin plazo para validar.

- **Precisión del 2026-12-18 (revisión de e35f220 de la PR #384, por delegación; [`plan/decisiones.md`](../decisiones.md), «Envío retroactivo registrado dentro del plazo»):** un envío retroactivo cuya hora de **registro** ya está dentro del plazo de 24 h no queda «a validar»: cumple a la hora del registro. Esta tarea solo valida los que quedan «a validar» (la hora declarada daría en plazo y la del registro no). Cargado por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md).
- **Desbloqueada el 2026-12-21** por [T1-364](T1-364-plan-seguimientos-de-la-384-la-391-la-398-y-el-hook-de-merge.md): la #384 (T1-172) se integró con el estado «a validar» (`a_validar_en`, migración 0029, `validarCambiaElPlazo`). Partir de cómo quedó en `desarrollo` (`cumplimientoDelEnvio`): un envío retroactivo con la constancia de cada destino queda «a validar» cuando la hora declarada cae en plazo y la del registro no (decisión del 2026-12-18, «Envío retroactivo registrado dentro del plazo»), y también cuando no hay `vence` (sin reloj del hecho relevante con vencimiento, no se puede decidir sin validar). Con el registro en plazo, o con las dos horas fuera, cumple a la hora del registro sin «a validar».

**Plan y resultado (2026-12-22)**

- **Hecho.** `POST /sucesos/comunicaciones/:id/validacion` (`validarEnvio` en `src/aplicacion/comunicaciones.ts`, reglas puras en `src/dominio/validacionDeEnvio.ts`), migración `0030-validaciones-de-comunicacion.sql`, evento `sucesos.comunicacion-validada`, auditoría `validar` del envío y del reloj, y `validacion` en toda comunicación leída. Se valida cada envío a un destino por separado.
- **Reloj:** aprobado cada destino, `cumplido_en` pasa a la hora declarada y `a_validar_en` a nulo; `cumplimientos_de_reloj` suma `validacion_aprobada` o `validacion_rechazada`. El tablero, el detalle, el estado de situación y la exportación lo toman de ahí. A un corte anterior a la validación, el estado de situación lee la hora declarada de la comunicación, porque el reloj ya no la guarda.
- **Con un destino rechazado el reloj queda fuera de plazo sin esperar al otro** (corregido el 2026-12-22 por decisión de la sesión de revisión: el contrato 24.3.1 obliga a informar al Concedente y a la AC en 24 h, y el anexo IV 5.5 multa por día de demora). El resultado es la hora del registro, la misma para los dos destinos. La decisión que falta se puede registrar y no lo cambia. No hay plazo para validar: el pliego no lo da.
- **Lo validado no cambia:** la base rechaza por SQL directo cambiar, borrar o repetir una decisión, tocar el cumplimiento validado, sacar el reloj de «a validar» sin las decisiones y decidir a quien intervino en el envío. Asociar una constancia a un envío ya validado da 409: si no, uno rechazado volvía a «a validar».
- **Códigos:** 422 `envio-no-validable` si no es retroactivo o no tiene evidencia; 409 si ya se validó o si el reloj no está a validar (por ejemplo, falta la evidencia del otro destino).
- **Fundamento:** al menos 20 caracteres, como el del descarte, y sin los datos reservados del suceso (422). No lo ve todo el que ve el suceso (nota siguiente); en las exportaciones va marcado `reservado` en la migración (columna fuera sin el rol), en lugar de sumarlo a `TEXTOS_LIBRES`, cuyo contenido exacto fija un test existente.
- **Quién ve el fundamento** (decisión de la sesión de revisión del 2026-12-22; contrato 24.3.1): quien validó, los usuarios `concesionario` de la empresa del suceso con un cargo en su línea y su ramal, y la CNRT (rol `cnrt`, la AC). Subcontratistas, operadores e internos sin cargo ahí ven la decisión y la fecha, con `fundamento` en null y `fundamentoReservado` en true. Regla `veElFundamento` en `src/dominio/validacionDeEnvio.ts`, aplicada en `visibles` (toda salida de una comunicación), con un test por rol. El expediente para la autoridad con `incluirReservados` aplica la misma regla: con el rol `datos_reservados` pero sin cargo ahí, el fundamento sale como «[reservado]» (`reservarFundamentos`, revisión del 2026-12-22). Tabla de roles en `modulos/sucesos/SPEC.md`.
- **La auditoría no guarda el fundamento** (revisión del 2026-12-22): `validar` guardaba el texto en `auditoria.registro.despues`, y la exportación completa sin reservados lo sacaba. Ahora guarda el id de la validación, la decisión, el cargo, quién, la fecha y `fundamento: { reservado: true, tabla }`. Sin huella, como `aplicacion/personas.ts`; la tabla es inalterable. Los demás registros (reloj, exportación con `fundamentosReservados`) y el outbox ya no lo llevaban: lo comprueba un test que lee todas las columnas como dueño. La auditoría que pide el criterio de aceptación («quién, cuándo, decisión, fundamento») queda así: el fundamento se encuentra por el id.
- **Quien no ve el fundamento tampoco ve quién validó ni con qué cargo** (misma revisión): `decididaPor` y `cargoOcupado` en null; la regla solo habilita la decisión y la fecha. Las exportaciones de `sucesos` siguen llevando `decidida_por` y `cargo_ocupado` en la tabla (no son columnas reservadas): si también se reservan ahí, es otra decisión.
- **Assert existente cambiado:** en `src/http/validacionDeEnvios.test.ts`, el del primer test («aprobar el envío a cada destino…») exigía el texto del fundamento en la auditoría, lo contrario de la regla. Ahora exige con igualdad exacta el objeto `validacion` guardado, sin el texto. Ningún otro cambió.
- **Test existente tocado:** `src/http/plugin.test.ts` fija la lista exacta de rutas; se le agregó la línea de la ruta nueva, sin cambiar título ni quitar nada.
- **Sin pantalla:** el criterio no la pide y el envío de la comunicación tampoco tiene; la validación se hace por la API. Las pantallas ya muestran el estado que resulta.
- **Revisión:** la sesión que implementó no tenía herramienta para lanzar subagentes, así que no hubo revisión independiente: la hizo el mismo agente sobre su diff con los criterios de `revisor-codigo` y `revisor-seguridad`. Falta una en contexto limpio antes de integrar.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** un envío a la autoridad cargado después del plazo, con una hora declarada en plazo, cuenta recién cuando otra persona con cargo de Jefe de UP aprueba cada destino. Si se rechaza uno, el aviso queda fuera de plazo.
- **Por qué es sensible:** define si se cumplió el plazo de 24 h de los hechos relevantes (contrato 24.3.1; multa de 100 UP por día del anexo IV 5.5).
- **Qué mirar:** si corresponde que valide el Jefe de UP y si alcanza un destino rechazado para dar el aviso por fuera de plazo. Se ve en el detalle del suceso, reloj «hecho relevante». Mirar también una excepción conocida: la exportación completa (la entrega de toda la base, ADR 0015, técnico 9.2.6), si se pide con los datos reservados, lleva el fundamento completo, como los demás datos reservados; lleva motivo y la piden y la aprueban dos personas distintas.
- **Quién lee el fundamento:** quien validó, los cargos del concesionario en esa línea y ese ramal, y la CNRT; un subcontratista, un operador o alguien sin cargo ven la decisión y la fecha, y que el fundamento está reservado. Mirar si alcanza con el rol de la CNRT para la AC (el Concedente no tiene rol en el sistema) y si está bien que el expediente para la autoridad lo lleve completo solo cuando lo arma quien lo puede leer: si lo arma alguien con el rol de datos reservados y sin cargo ahí, dice «[reservado]».
- **Si está mal:** se cambia el cargo o la regla en `src/dominio/validacionDeEnvio.ts` y en los controles de la migración 0030. Lo ya validado no se modifica: queda en el historial y, sin el texto del fundamento, en la auditoría.
