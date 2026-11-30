---
id: T1-65
titulo: Web: montar las páginas de sucesos y e2e del aviso nuevo
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-26, T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar las páginas de sucesos apenas existe su primera pantalla (ADR 0010), con el e2e del alta de un aviso.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: cargar un aviso con los datos mínimos, ver los faltantes y guardarlo; un rol sin permiso de escritura no ve la acción.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-65): 1) sumar `@crm/sucesos` a `apps/web` y montar `paginas` de `@crm/sucesos/web` en `MODULOS_CON_PANTALLAS` (slug `sucesos`), con su test en `modulos.test.tsx`; 2) API de sucesos de prueba para Playwright (`e2e/api-sucesos-falsa.ts`: alta con 422 sin hora, ramal o km; 403 a la CNRT; `datosFaltantes` de los once; paso a informado con 422 si falta alguno) y el journey en `e2e/sucesos.spec.ts` a 375 y 1280 px con axe y sin scroll horizontal; 3) `pnpm verificar` y la suite e2e completa.
- Hecho: `/modulos/sucesos/nuevo` monta el aviso nuevo (T1-26), de escritura; sin portada propia, `/modulos/sucesos` muestra la ficha con el enlace «Aviso nuevo» (la CNRT no lo ve). El e2e carga los datos mínimos (línea, ramal, km, hora del suceso y la clasificación), ve en «Estado de los once» los 9 que faltan, intenta informar (lo frena la pantalla sin pedir nada a la API) y lo registra sin informar: número, ubicación, estado «Registrado» y la lista de faltantes; comprueba el cuerpo del alta y el token. La CNRT no ve el enlace en la ficha y por URL recibe «Tu acceso es de solo lectura», sin ninguna escritura (REQ-PLA-006).
- Los e2e de acceso, alcance, comandos, marco y shell usaban `/modulos/sucesos` como el módulo «todavía sin pantallas» (ficha genérica con «Sin habilitar», «Nuevo registro» y «Va a mostrar lo de…»). Con sucesos montado esa premisa dejó de valer: los tests que dependían de ella pasan a usar ERP (`/modulos/erp`, etapa 4), con los mismos asserts. Cuando se monte ERP habrá que elegir otro módulo sin pantallas.
- La API de sucesos de prueba replica la regla de los once datos de `modulos/sucesos/src/dominio/onceDatos.ts` (no se importa: `apps/web` solo usa la entrada `web` del módulo). Si cambia esa regla, hay que actualizarla.
- Revisión: no había herramienta de subagentes en esta sesión; la revisión de código y UI la hizo la misma sesión con los criterios de `revisor-codigo` y `revisor-ui`. Sin hallazgos críticos ni altos.
- Verificación: `pnpm verificar` en verde (base `crm_t1_65`); `pnpm --filter @crm/web e2e`: 140 pasados.
