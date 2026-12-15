---
id: T1-118
titulo: Sucesos: el cierre del cruce irregular valida el cruce contra la red antes de publicarlo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-41, T1-120]
requisitos: []
requiere_humano: false
---

## Objetivo

Hoy sucesos guarda el `cruceId` del cierre como texto libre y lo publica sin validarlo. La revisión de la PR #133 (T1-41) mostró el riesgo: con ese dato, red ferroviaria da de baja un PaN.

## Criterio de aceptación

- Al registrar el cierre, si viene `cruceId`, se valida con la consulta de PaN por id que suma T1-120 en `ConsultasDeRed` (de `@crm/red-ferroviaria/contratos`). El cierre se acepta solo si el PaN existe, está vigente y está en la línea y el ramal del suceso, con el **mismo km**. La consulta se hace con la fecha del cierre. La tolerancia es igualdad exacta, el mismo criterio que T1-41 exige al suscriptor (motivo `cruce-en-otro-km`), y queda pendiente de validar con el asesor.
- Si la validación falla, el cierre responde 422 con un motivo propio. Hay un test por caso:
  - mismo PaN, se acepta;
  - otro PaN del ramal en otro km, 422;
  - PaN vigente de otro ramal (u otra línea) con el mismo km, 422;
  - PaN inexistente, 422;
  - PaN dado de baja, 422.

## Fuentes

- Revisión automática de la PR #133 (T1-41); ADR 0009.

## Notas

- Hecha (2026-12-15). Plan seguido: (1) regla pura `validarCruceDelCierre` en `modulos/sucesos/src/dominio/pasoANivel.ts` (PaN existente, vigente a la fecha, misma línea y ramal, mismo km al metro; interpretación a validar con el asesor); (2) `cerrarCruceIrregular` (`src/aplicacion/pasoANivel.ts`) consulta `ConsultasDeRed.pasoANivel` dentro de la transacción del cierre, con la fecha civil argentina de `cerradoEn`, después de la constancia y antes de insertar; (3) tests de integración en `src/http/pasoANivel.test.ts` contra la base real con la red en memoria del puerto (ADR 0009 §2), que ahora implementa `pasoANivel` y admite línea y baja en los PaN de prueba.
- Motivos del 422, todos sobre el campo `cruceId`: `cruce-inexistente`, `cruce-dado-de-baja`, `cruce-de-otro-ramal` (otra línea u otro ramal) y `cruce-en-otro-km`, con los mismos nombres que usa el suscriptor de red ferroviaria. Si el puerto no trae la consulta opcional `pasoANivel`, el cierre con cruce responde 503 `red-no-disponible` en lugar de publicar un cruce sin validar (la de `crearConsultasDeRed()` siempre la trae). Sin `cruceId`, nada cambia.
- Ajuste por la revisión de la PR #334 (2026-12-15): los mensajes del 422 mostraban la línea, el ramal y el km del PaN encontrado y, como la consulta no filtra por alcance, la ruta servía de oráculo para enumerar el maestro de PaN de otras líneas (ids secuenciales). Ahora los mensajes son fijos («El paso a nivel no corresponde a la línea y el ramal del suceso», «El paso a nivel no está en el km del suceso», etc.) y la línea y el ramal se revisan antes que la vigencia: un PaN ajeno responde `cruce-de-otro-ramal` aunque esté dado de baja, y `cruce-dado-de-baja` y `cruce-en-otro-km` quedan solo para PaN de la línea y el ramal del suceso. Los motivos no cambian. Tests nuevos en `src/dominio/pasoANivel.test.ts` y `src/http/pasoANivel.test.ts` (fixture `pan-sm-m7-287`, de otra línea, otro ramal, otro km y dado de baja).
- El escenario de `src/http/pasoANivel.test.ts` registra en la red en memoria el PaN `pan-c3-312` del test previo del cierre: con la validación, un `cruceId` que la red no conoce ya no se acepta. No se tocó ninguna aserción.
- Sin migración, sin cambios en otros módulos. `requisitos: []`: los tests nombran REQ-SUC-032, el requisito del cierre, que no cambia de estado.

- Reformulada por T1-119 (2026-11-30), según la revisión de la #139. El riesgo de baja sin validar lo cierra T1-41 con el criterio de km que le sumó T1-119 en la revisión de la #141 (el suscriptor rechaza `cruce-en-otro-km`); la implementación de la PR #133 todavía no lo tenía. Esta tarea es una defensa en profundidad del lado de sucesos.

- Creada por T1-115 (2026-11-30).
