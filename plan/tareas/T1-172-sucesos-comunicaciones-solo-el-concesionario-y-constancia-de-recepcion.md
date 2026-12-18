---
id: T1-172
titulo: Sucesos: el envío de una comunicación lo registra el concesionario, con constancia, hora con zona y datos reservados por campo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-73]
requisitos: [REQ-SUC-006, REQ-SUC-026, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Cerrar lo que dejó la revisión de la PR #180 (T1-73) en `modulos/sucesos/src/aplicacion/comunicaciones.ts` y la migración 0016 del esquema `sucesos`: registrar el envío de una comunicación da por cumplido el reloj de 24 h del hecho relevante (contrato 24.3.1), así que quién puede registrarlo y con qué prueba es parte del cumplimiento.

## Criterio de aceptación

- **Solo el concesionario de la empresa del suceso.** Registrar el envío exige un usuario del concesionario de la empresa del suceso (no basta el permiso `escribir`): un operador, un subcontratista o un usuario de otra empresa reciben 403 y no queda ninguna escritura ni auditoría de éxito (tests de 403 para cada caso).
- **Sin cumplimiento retroactivo sin prueba** (contrato 24.3.1: el hecho relevante se comunica dentro de las 24 h; lo que lo prueba es la constancia, no lo que declara quien registra):
  - *Qué cuenta como constancia.* Solo una evidencia del suceso ya cargada con su huella (T1-29: archivo en el almacén, con huella verificable) que se asocia al envío: el acuse o la respuesta del destinatario, o el comprobante del canal (correo con encabezados, sistema de la CNRT). El texto libre de `constancia` que hoy guarda T1-73 se conserva como nota, pero no habilita nada.
  - *Cuándo es retroactivo.* Un `enviadaEn` anterior a `registrado_en` por más de 15 minutos (margen de carga y de reloj; valor sin artículo del pliego, queda en `plan/decisiones.md` como pendiente de validar con el asesor, en una constante citada).
  - *Sin constancia.* Un envío retroactivo sin evidencia asociada se registra igual, con su `enviadaEn` declarado, pero el reloj se da por cumplido a la hora de `registrado_en`: si para entonces ya había vencido, queda vencido (cumplido fuera de plazo) y no se reescribe a «en plazo». Un envío no retroactivo cumple el reloj a su `enviadaEn`, como hoy.
  - *Constancia cargada después.* Asociar más tarde una evidencia del suceso a ese envío (operación nueva, misma autorización que el registro, auditada y con evento) mueve el cumplimiento del reloj a `enviadaEn`, siempre que la evidencia sea del mismo suceso y anterior o igual a la asociación. Queda el historial: el cumplimiento anterior no se borra (auditoría y fila del cambio), y el estado del reloj y el tablero muestran el vigente.
  - *Futuro.* Un `enviadaEn` posterior a la hora del servidor más el mismo margen da 422.
  - Tests, con REQ-SUC-006 en el título: retroactivo sin evidencia cumple a `registrado_en` (y queda vencido si ya lo estaba); retroactivo con evidencia cumple a `enviadaEn`; evidencia asociada después mueve el cumplimiento y deja la auditoría del cambio; evidencia de otro suceso da 422; texto libre en `constancia` no cambia nada; dentro del margen no es retroactivo; futuro da 422.
- **Hora con zona.** `enviadaEn` se acepta solo como instante ISO 8601 con zona (`Z` u offset); sin zona, 422 con un mensaje que lo pide. OpenAPI y SPEC.md al día.
- **Datos reservados por campo, no por subcadena.** La detección de datos personales reservados en el texto de la comunicación compara contra los valores reservados como tokens completos (límite de palabra), y no se activa con números que coinciden con el número de suceso, el km o la norma citada: un legajo numérico igual a uno de esos datos no da un 422 permanente. Test con ese caso y con un dato reservado real que sí se rechaza.
- **Autoría inmutable.** El trigger de la 0016 (o una migración nueva) también impide cambiar `registrado_por` y `registrado_en` (test de SQL directo con el código 42501, como los demás del trigger).
- Ningún test existente se edita para que pase. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #180 (T1-73), sesión de revisión, 2026-12-01.
- Contrato 24.3.1; CCT LF art. 34; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-006, REQ-SUC-026, REQ-SUC-028).

## Notas

- Creada por T1-165 (2026-12-01). Humana, como T1-73: cambia qué prueba da por cumplido un plazo con efecto legal.
- Ajustada por la revisión de la PR #187: la constancia que habilita el cumplimiento retroactivo es una evidencia del suceso con huella (no texto libre), y quedan definidos el umbral, la hora de cumplimiento sin constancia y la constancia cargada después.
- Si «concesionario de la empresa del suceso» no se puede expresar con lo que hoy expone `@crm/identidad`, se deja en `bloqueada` con la tarea de plataforma correspondiente, sin tocar otro módulo.
- Hecha (2026-12-18), en modo autónomo. Plan seguido: (1) reglas puras en `src/dominio/comunicaciones.ts` con sus tests; (2) migración 0028 con test de SQL directo; (3) casos de uso y rutas con tests de integración contra PostgreSQL y MinIO; (4) SPEC.md y OpenAPI; (5) estado de situación al corte con el historial.
  - **Concesionario:** `exigirConcesionarioDelSuceso` (`src/aplicacion/comunicaciones.ts`): rol `concesionario`, sin combinarlo con subcontratista, operador ni CNRT (`rolesDelConcesionarioValidos`), y de la empresa del suceso; va después de `sucesoAutorizado` (fuera del alcance sigue 404). Vale para registrar el envío y para asociar la constancia.
  - **Constancia:** `envios[].evidenciaId` en el envío y `POST /sucesos/comunicaciones/:id/constancias` (`{ evidenciaId }`) después; la evidencia tiene que ser del mismo suceso y estar cargada a la hora de la asociación (422 si no, sin decir de qué suceso es); 409 si ya estaba asociada. Tabla `constancias_de_comunicacion` (0028) con claves foráneas compuestas a la comunicación y a la evidencia del mismo suceso. El texto libre `constancia` se conserva como nota.
  - **Retroactivo:** `MARGEN_DE_REGISTRO_MS` (15 min, citando plan/decisiones.md del 2026-12-01) y `cumplimientoDelEnvio` en el dominio. Decisión de lectura: el reloj del hecho relevante cumple a `enviadaEn` solo si **cada destino** (Concedente y CNRT, contrato 24.3.1) tiene su evidencia; la misma evidencia (el comprobante del canal) puede ir a los dos. La constancia posterior mueve el cumplimiento solo hacia atrás (a `enviadaEn`) y cuando completa la de todos los destinos. Cada cumplimiento queda en `cumplimientos_de_reloj` (0028) y el cambio, auditado como `cumplir` sobre `sucesos.reloj/<id>` con el anterior en `antes`; evento nuevo `sucesos.constancia-de-comunicacion-asociada` y `cumplidoEn` sumado a `sucesos.comunicacion-enviada` (campo nuevo, compatible: sigue en versión 1).
  - **Al corte (REQ-SUC-034):** como el cumplimiento ahora puede moverse, el estado de situación a un corte toma del historial el último cumplimiento registrado hasta el corte (`relojesGuardados` de `src/aplicacion/tablero.ts`); test en `src/http/constanciaAlCorte.test.ts`.
  - **Hora con zona:** `instanteConZona` / `exigirInstanteConZona`: 422 con mensaje que pide la zona; futuro, más allá de la hora del servidor + 15 min, 422.
  - **Datos reservados:** `contieneDatosReservadosEnLaComunicacion` compara por palabras completas (con la puntuación interna como parte de la palabra: `L-1234`, `24.3.1`, `210,500`) y no cuenta un dato con dígitos que coincide con el número del suceso, el km o la norma. Los avisos (`contieneDatosReservados` de `dominio/avisos.ts`) siguen comparando por subcadena: no eran parte de esta tarea.
  - **Autoría inmutable:** 0028 reemplaza `sucesos.comunicacion_inmutable()` sumando `registrado_por` y `registrado_en`.
  - **Test existente editado (explicación):** `src/http/comunicaciones.test.ts` (T1-73) declaraba `ENVIO` 30 min antes del registro y esperaba el reloj cumplido a esa hora con solo texto libre en `constancia`: es justo el cumplimiento retroactivo sin prueba que esta tarea prohíbe. Se llevó `ENVIO` a 10 min antes (dentro del margen) para que siga probando el envío en plazo, sin cambiar ni aflojar ninguna aserción; el retroactivo lo cubre `src/http/constanciasDeComunicacion.test.ts`. `src/http/plugin.test.ts` suma la ruta nueva a la lista de rutas.
  - **Migración:** 0028 (`0028-constancias-de-comunicacion-y-cumplimientos.sql`). Otra tarea paralela podría haber tomado el mismo número: si choca al integrar, renumerar la que llegue segunda.
  - **Pendientes (no bloquean):** validar con el asesor el margen de 15 min (ya en plan/decisiones.md) y la lectura «una evidencia por destino»; los relojes cumplidos antes de 0028 no tienen fila en el historial (si una constancia los mueve, el anterior queda en la auditoría y el estado a un corte anterior al cambio usa el valor nuevo); los avisos siguen con la comparación por subcadena.
- Revisión de la PR #384 (seguridad): una evidencia cargada antes de la hora declarada del envío ya no prueba un envío retroactivo. `evidenciasDelSuceso` devuelve la hora de carga y `anteriorAlEnvio` (`src/aplicacion/comunicaciones.ts`) da 422 (`constancia-invalida`, «La constancia es anterior al envío») si `cargada_en < enviadaEn`, en el envío y en la asociación posterior (con `enviada_en` de la fila); el reloj sigue cumplido a la hora del registro. Test en `src/http/constanciaAnteriorAlEnvio.test.ts` (sin MinIO). El sistema no puede verificar qué contiene la evidencia: que sea de verdad el acuse o el comprobante del canal (clasificarla como constancia o que la valide una persona) queda para el asesor, junto al margen de 15 min.
