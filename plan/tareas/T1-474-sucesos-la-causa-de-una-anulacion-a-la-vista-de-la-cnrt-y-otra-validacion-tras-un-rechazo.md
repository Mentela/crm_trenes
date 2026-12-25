---
id: T1-474
titulo: Sucesos: la causa de una anulación, a la vista de la CNRT, y otra validación tras un rechazo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-452]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Con [T1-452](T1-452-sucesos-anular-un-envio-a-la-cnrt-mal-registrado.md) se puede anular un envío a la CNRT. Quedan dos problemas. La CNRT ve que un período pasa de cumplido a vencido sin ninguna explicación. Y si un envío se rechazó porque se cargó un acuse equivocado, el envío correcto ya no se puede validar: el período queda «cumplida tarde». **Tiene que estar antes del primer envío real a la CNRT.**

## Criterio de aceptación

- Anular pide una causa de una lista: «rebotó», «cargado por error», «documento equivocado» u «otra». Es obligatoria y la CNRT la ve. El motivo escrito y quién anuló siguen reservados.
- Si el envío rechazado se anula y se registra otro del mismo período, ese otro se puede validar una vez más. Lo decide un Jefe de UP distinto de quien lo registró, con el rechazo anterior y su fundamento a la vista.
- Con un segundo rechazo no hay otra validación. Sin anular el rechazado, tampoco.
- El rechazo sigue en el historial. La base exige las mismas reglas.
- `SPEC.md` («Relojes») deja de decir que nadie puede validar un envío: desde [T1-461](T1-461-identidad-los-jefes-de-up-del-realm-de-desarrollo-ven-todas-las-empresas-de-sus-lineas.md) pueden los dos Jefes de UP del entorno de pruebas.
- Tests vistos en rojo por cada regla, y con dos conexiones para la validación y la anulación a la vez. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1, 24 y 24.1.3.1; técnico 8.4.1; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** plazos y presentaciones ante la autoridad. Prioridad media.
- Pedida por la sesión de revisión en la PR #476, 2026-12-25. La pantalla es de [T1-451](T1-451-sucesos-emitir-enviar-y-validar-el-parte-y-el-registro-desde-la-pantalla.md).

### Qué se hizo (2026-12-25)

- **Causa.** `POST /sucesos/envios-a-la-cnrt/:id/anulacion` pide `causa`: `rebotado`, `cargado_por_error`, `documento_equivocado` u `otra`. Si falta, 422 `anulacion-sin-causa`; si no es de la lista, 400. La ve quien ve el documento, también la CNRT, y sale en la exportación y en el evento. El motivo y quién anuló siguen siendo solo del concesionario.
- **Anulaciones anteriores.** Quedan con `causa: null` («sin dato»). La migración 0034 no las completa ni las cambia. La base exige la causa al agregar, con un trigger: un `not null` no se podría poner sin inventarla, y un `check` impediría extender la conservación de esas filas.
- **Una validación más.** Con un rechazo en el período, un envío queda a validar solo si el rechazado se anuló y el nuevo se registró después de esa anulación. Es la lectura literal del criterio («se anula y se registra otro»): uno que ya estaba registrado se anula y se registra de nuevo. Así, anular por sí solo sigue sin mejorar el período.
- **El rechazo, a la vista.** El envío lleva `rechazoAnterior` con el fundamento, aunque el rechazado sea de otro documento del mismo período. Quien decide manda ese id en `rechazoAnteriorId`; si falta o es otro, 409 `rechazo-anterior-distinto`. Queda guardado con su decisión.
- **Una sola.** Lo que se gasta es la decisión. Si el envío nuevo se anula antes de que alguien decida, se puede registrar otro. Ya decidido no hay otra, ni si se rechazó ni si se aprobó y después se anuló.
- **Quién.** Un Jefe de UP de la línea que no registró ese envío ni el rechazado: si no, quien declaró la hora rechazada la aprobaría en el envío que carga otra persona. Da 403, y la base también lo rechaza. Puede ser el mismo que rechazó el anterior, o quien solo lo anuló. Lo decidió la sesión de revisión en la PR #495, 2026-12-25.
- **En la base.** `rechazo_anterior_id` es único, y un trigger toma los envíos del período y exige nombrar el rechazo, que el rechazado esté anulado y que el nuevo se haya registrado después. Probado con dos conexiones y `crm_app`: dos validaciones de dos envíos, un rechazo contra otra validación y la anulación del rechazado contra la validación. Las carreras por la ruta van en `src/http/anulacionDeEnvios.test.ts`.
- **Auditoría.** El motivo de una anulación y el fundamento de una decisión van como «[reservado]», la regla de T1-473: los dos están en su tabla y no se pisan, así que no hace falta copiarlos a `textos_de_la_auditoria`.
- **`SPEC.md`.** Dice que en el entorno de pruebas los dos Jefes de UP pueden validar (comprobado en `plataforma/identidad/keycloak/realm-crm.json`).

### Para T1-451 (cambia el contrato de la API; no se tocó `apps/web`)

- Anular: `causa` es obligatoria, además de `motivo`. Sin ella la API responde 422.
- Validar: si el envío trae `rechazoAnterior`, mostrar su fundamento y mandar su `id` en `rechazoAnteriorId`.
- Leer: cada envío suma `rechazoAnterior` y `anulacion.causa` (null es «sin dato»).
- Hoy ninguna pantalla usa estas rutas.

### Asserts existentes que cambiaron

- `src/http/anulacionDeEnvios.test.ts`:
  - «anular un envío rechazado no da otra oportunidad de validar uno cargado tarde»: exigía que el envío registrado después quedara `cumplida_tarde`, sin validar, y 409 `envio-no-validable`. Es la regla que cambia esta tarea. Lo reemplaza «anulado el rechazado, el que se registra después se valida una vez más…»: exige `a_validar`, 409 si no se nombra el rechazo y 201 si se lo nombra. Lo que sigue prohibido lo exigen los tests nuevos de «otra validación tras un rechazo».
  - «con motivo, el envío queda…»: exige además la causa.
  - «se audita y publica sin el motivo ni quién…»: la lista exacta de datos del evento suma `causa`, y la auditoría exige además `motivo: "[reservado]"`.
  - «la CNRT ve que se anuló…»: la anulación exacta que ve la CNRT suma `causa`; el motivo y quién siguen exigidos en null. La fila exportada exige además la causa.
  - «el OpenAPI publica la ruta…»: exige además las cuatro causas.
- `src/dominio/remisionALaCnrt.test.ts`:
  - «anular un envío rechazado no borra el rechazo: otro cargado tarde sigue sin quedar a validar»: exigía `cumplida_tarde`; el mismo caso exige ahora `a_validar`. Lo reemplazan tres tests de «tras un rechazo».
  - «un envío a validar que se anula deja de estarlo»: exigía `esEnvioAValidar` en falso; ahora, que `enviosAValidar` devuelva la lista vacía. Es lo mismo sobre la función nueva.
- En esos dos archivos y en `src/db/documentosALaCnrt.test.ts` cambian también los datos: las anulaciones llevan causa, y un envío de prueba lleva `anuladoEn` y `trasUnRechazo` en lugar de `anulado`.

### Qué queda sin cumplir o sin probar

- **Un segundo rechazo sale más caro.** Con el envío rechazado anulado, el período cumple a la hora en que se registró el nuevo, que es más tarde que la del rechazado. Si el nuevo también se rechaza, son más días de demora (en el registro semestral, 100 UP por día; anexo IV 5.5). La API no lo avisa antes de anular.
- **Una anulación mientras se sube el acuse nuevo.** La hora de registro se toma antes de subir el archivo. Si el rechazado se anula durante esa subida, el envío nuevo queda registrado antes de la anulación y validarlo da 409 `envio-no-validable`. Se resuelve anulándolo y registrándolo de nuevo. Visto en el código, sin test.
- **La causa no se corrige.** Como la anulación, queda como se cargó.
- **Pantalla.** Es de T1-451. Sin pantallas tocadas, no se corrió Playwright.
- **Revisión.** La primera la hizo el mismo agente. Después la miraron revisores en contexto limpio: solo encontraron un comentario desactualizado, que se corrigió. La sesión de revisión encontró que podía decidir quien registró el envío rechazado, y también se corrigió, con un test por la ruta y otro en la base vistos en rojo.
- `pnpm verificar` entero, con cobertura, queda para el CI.

### Verificación

Con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, y Vitest sobre `modulos/sucesos` (112 archivos, 1552 tests) y sobre `apps/api`, `modulos/exportacion` y la exportación y la composición de `apps/worker` (46 archivos, 571 tests).

Cada regla se vio en rojo de dos maneras: los tests, antes de escribir el código (35 fallaron, contando los que ya existían y ahora mandan la causa), y después quitando una por una quince condiciones del dominio, del caso de uso y de la migración (cada una hizo fallar al menos un test).

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** anular un envío a la CNRT pide una causa de una lista (rebotó, cargado por error, documento equivocado u otra), y la CNRT la ve. Si un envío se rechazó y se anuló, el que se registra después se puede validar una sola vez más. Cambiaron asserts en dos archivos de tests: `src/http/anulacionDeEnvios.test.ts` y `src/dominio/remisionALaCnrt.test.ts` exigían que, tras un rechazo, ningún envío quedara a validar aunque el rechazado se anulara, y ahora exigen que quede una vez; el primero exige además la causa donde antes solo exigía el motivo, y en la auditoría «[reservado]» en el lugar del motivo.
- **Por qué es sensible:** esa segunda validación puede pasar un período de «cumplida tarde» a «cumplida» ante la autoridad, y la demora del registro semestral se multa por día (anexo IV 5.5). La causa es información que la CNRT antes no recibía.
- **Qué mirar:** ¿se acepta que decida la segunda vez el mismo Jefe de UP que rechazó el primer envío, o el que solo lo anuló? No puede quien registró cualquiera de los dos envíos. ¿Y que la CNRT vea «otra» sin ninguna explicación más cuando la causa no es ninguna de las tres primeras?
- **Si está mal:** quién decide y qué ve la CNRT se cambian en `modulos/sucesos/src/aplicacion/documentosALaCnrt.ts` (`validarEnvioALaCnrt` y `envioDe`), sin migración; cambiar la lista de causas o volver a prohibir la segunda validación pide además una migración. Las anulaciones y las validaciones ya hechas no se pueden cambiar ni borrar, porque la base lo rechaza, y un envío ya aprobado sigue contando como cumplido a su hora declarada salvo que se anule.
