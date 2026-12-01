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
- **Sin cumplimiento retroactivo sin prueba.** Un `enviadaEn` anterior al registro solo da por cumplido el reloj si viene con la constancia de envío o de recepción adjunta (la referencia que ya guarda T1-73); sin constancia, el envío queda registrado pero el reloj sigue abierto o vencido según la hora real del registro. Un `enviadaEn` futuro (más allá de un margen de reloj de pocos minutos) da 422. Tests de los tres casos.
- **Hora con zona.** `enviadaEn` se acepta solo como instante ISO 8601 con zona (`Z` u offset); sin zona, 422 con un mensaje que lo pide. OpenAPI y SPEC.md al día.
- **Datos reservados por campo, no por subcadena.** La detección de datos personales reservados en el texto de la comunicación compara contra los valores reservados como tokens completos (límite de palabra), y no se activa con números que coinciden con el número de suceso, el km o la norma citada: un legajo numérico igual a uno de esos datos no da un 422 permanente. Test con ese caso y con un dato reservado real que sí se rechaza.
- **Autoría inmutable.** El trigger de la 0016 (o una migración nueva) también impide cambiar `registrado_por` y `registrado_en` (test de SQL directo con el código 42501, como los demás del trigger).
- Ningún test existente se edita para que pase. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #180 (T1-73), sesión de revisión, 2026-12-01.
- Contrato 24.3.1; CCT LF art. 34; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-006, REQ-SUC-026, REQ-SUC-028).

## Notas

- Creada por T1-165 (2026-12-01). Humana, como T1-73: cambia qué prueba da por cumplido un plazo con efecto legal.
- Si «concesionario de la empresa del suceso» no se puede expresar con lo que hoy expone `@crm/identidad`, se deja en `bloqueada` con la tarea de plataforma correspondiente, sin tocar otro módulo.
