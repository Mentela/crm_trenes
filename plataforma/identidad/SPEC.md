# @crm/identidad

Identidad de la plataforma ([ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)): verificación del access token (JWT) del realm `crm` de Keycloak, roles por empresa, línea y ramal, cargos funcionales y permisos por ruta.

## Entradas

- `crearVerificador(opciones)` (`src/verificador.ts`): convierte el token en `Usuario` o lanza un `ErrorDeDominio` (ver «Errores del verificador»).
- El plugin de Fastify (`src/plugin.ts`): toda ruta declara `config.permiso`; autentica, autoriza por rol y audita las consultas de la CNRT y las rutas reservadas. La dirección que guarda la auditoría y la del `instance` de un 401 o un 403 son solo el camino, sin consulta ni servidor (`soloElCamino` de `@crm/nucleo`, T1-527 y T1-539).
- `exigir()`, `filtroDeAlcance()` y el catálogo de roles (`src/permisos.ts`); cargos (`src/cargos.ts`); alcance por la red (`src/asignaciones.ts`).
- `@crm/identidad/pruebas`: emisor de tokens de prueba y usuarios de ejemplo.

## Errores del verificador

El plugin los responde como `application/problem+json` (RFC 9457) con el `codigo` en la raíz.

| Caso | Estado | `codigo` | `WWW-Authenticate` |
| --- | --- | --- | --- |
| Sin token, firma inválida, otro emisor, otra audiencia, `typ` que no es `Bearer`, claims faltantes o mal formados | 401 | `no-autenticado` | sí |
| Token vencido | 401 | `token-vencido` | sí |
| Token válido con un rol reservado que no corresponde, o con `concesionario` combinado con subcontratista, operador o CNRT (T1-197) | 403 | `rol-reservado-no-habilitado` | no |
| El JWKS del realm no responde o es inválido | 500 (se propaga) | — | — |

## Contrato del 403 de rol reservado no habilitado

Lo fija el consumidor (`@crm/ui`, T1-113, por analogía con el [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) §1; la tabla completa del lado del cliente está en [plataforma/ui/SPEC.md](../ui/SPEC.md)) y lo cumple el verificador (T1-112). Decisión del 2026-11-30 en `plan/decisiones.md`.

| Qué | Valor |
| --- | --- |
| Cuándo | El token es válido (firma, emisor, audiencia, `typ` y claims ya verificados) pero `rolesReservadosValidos` lo rechaza: un rol reservado (`administracion`, `datos_reservados`) en un usuario de otra empresa, sin `empresaConcesionaria` configurada, o combinado con un rol que no lo admite (subcontratista, operador, CNRT). También cuando `rolesDelConcesionarioValidos` lo rechaza: `concesionario` combinado con un rol de `ROLES_INCOMPATIBLES_CON_CONCESIONARIO` (subcontratista, operador, CNRT; T1-197). Mismo código y no uno propio: la web toma cualquier otro 403 como rechazo definitivo. Contrato 7.2.10.2 y Ley 25.326. |
| Orden | El chequeo va **después** de toda la verificación del token: un token falsificado, vencido o mal formado sigue en 401 aunque traiga un rol reservado. |
| Estado HTTP | **403** (RFC 9110: autenticado sin permiso), nunca 401: no es una sesión vencida y renovar el token no lo arregla. Sin `WWW-Authenticate`. |
| Cuerpo | `application/problem+json` con `codigo: "rol-reservado-no-habilitado"` (`CODIGO_ROL_RESERVADO_NO_HABILITADO`, el mismo valor que exporta `@crm/ui`). `title` y `detail` son libres. |
| Error | `rolReservadoNoHabilitado()` de `src/verificador.ts`, un `ErrorDeDominio` con `estado: 403`. |
| Consumidores | El cliente HTTP de `@crm/ui` avisa a la sesión sin renovar ni vencerla; la cola sin conexión se detiene con `detenido: "rol-reservado-no-habilitado"`; `apps/web` muestra su aviso propio (T1-109). |

Tests: `src/verificador.test.ts` (los tres casos en 403, los roles combinados del concesionario en 403 y los tokens inválidos con esos roles en 401) y `src/plugin.test.ts` (la respuesta HTTP).
