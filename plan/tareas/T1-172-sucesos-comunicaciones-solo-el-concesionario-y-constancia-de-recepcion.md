---
id: T1-172
titulo: Sucesos: el envío de una comunicación lo registra el concesionario, con constancia, hora con zona y datos reservados por campo
etapa: 1
modulo: modulos/sucesos
estado: lista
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
