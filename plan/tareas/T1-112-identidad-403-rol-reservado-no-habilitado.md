---
id: T1-112
titulo: Identidad: el verificador rechaza un rol reservado no habilitado con 403 propio, no con 401
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: [T1-109, T1-113]
requisitos: []
requiere_humano: true
---

## Objetivo

Que `crearVerificador` distinga un token **válido** con un rol reservado que no corresponde de un token inválido. Hoy `plataforma/identidad/src/verificador.ts` lanza `noAutenticado(...)` (401 `no-autenticado`) en los dos casos y la web lo toma como sesión vencida: «Tu sesión venció» en bucle.

## Criterio de aceptación

- Solo **después** de verificar firma, emisor, audiencia, `typ` y claims, si `rolesReservadosValidos` rechaza el usuario, el verificador lanza un `ErrorDeDominio` con `estado: 403` y `codigo: "rol-reservado-no-habilitado"`. Un token falsificado, vencido o mal formado sigue en 401 `no-autenticado` aunque traiga un rol reservado (test).
- Cubre los tres casos que rechaza `rolesReservadosValidos`: un rol reservado de otra empresa, sin `empresaConcesionaria` configurada y un rol reservado combinado con un rol o una empresa que no lo admiten. Los tests de `verificador.test.ts` que hoy fijan 401 para esos casos pasan a fijar el 403 (cambia el contrato, no se afloja: siguen afirmando estado y código exactos).
- Cumple el contrato que fijan del lado del consumidor T1-113 (`@crm/ui`: cliente y cola) y T1-109 (`apps/web`) y lo copia a la documentación de identidad.

## Fuentes

- Revisión de la PR #116 (sesión de revisión); revisión de la PR #126.
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md); [ADR 0012](../../docs/adr/0012-contrato-de-eventos-y-designaciones.md) §1 (contrato fijado por el consumidor, aplicado por analogía a un código de error).

## Notas

- Creada por T1-104 (2026-11-30), en la revisión de la PR #126. `requiere_humano: true` por ser de `plataforma/identidad` (T0-30, instrucción 8). Es hoja: de ella solo depende T1-103, también humana. Mientras no esté hecha, no asignar roles reservados en Keycloak.
- Plan (2026-12-01, T1-112): 1) tests primero en `verificador.test.ts` (los tres casos de `rolesReservadosValidos` pasan a fijar 403 `rol-reservado-no-habilitado` con estado y código exactos; tokens falsificados, de otro emisor, otra audiencia, `typ` ID, claims faltantes o mal formados, firma rota y vencidos con rol reservado siguen en 401) y en `plugin.test.ts` (respuesta HTTP 403 problem+json, `codigo` en la raíz, sin `WWW-Authenticate`, sin auditar); 2) `rolReservadoNoHabilitado()` y `CODIGO_ROL_RESERVADO_NO_HABILITADO` en `verificador.ts`, lanzado recién después de toda la verificación; 3) contrato copiado a `plataforma/identidad/SPEC.md`.
- Hecho (2026-12-01): el verificador lanza `ErrorDeDominio` 403 `rol-reservado-no-habilitado` en lugar de 401 `no-autenticado` para un token válido con un rol reservado no habilitado; el plugin ya respondía cualquier `ErrorDeDominio` del verificador con su estado y solo pone `WWW-Authenticate` en los 401, así que no hizo falta tocarlo. Sin requisitos asociados (`requisitos: []`). `pnpm verificar` en verde. La revisión se hizo siguiendo los roles `revisor-codigo` y `revisor-seguridad` sin subagentes (la herramienta de subagentes no estaba disponible en la sesión autónoma): sin problemas confirmados. Sigue `requiere_humano: true`: la integración la aprueba una persona.
