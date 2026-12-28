---
id: T1-538
titulo: API: el log no lleva el servidor de la dirección, y una plantilla que no se lee frena la escritura
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-526, T1-537]
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Dos restos de las PR #547 y #549. `sinConsulta` (`apps/api/src/direccion.ts`) saca la consulta pero deja el esquema y el servidor: si alguien escribe un usuario y una clave en la dirección, quedan en el log y en la respuesta del error. Y `recursoDe` (`apps/api/src/modoDegradado.ts`) no reconoce una plantilla con `*` o como `pl-:id`: la toma por un alta y no comprueba de qué línea es el recurso.

## Criterio de aceptación

- El log (`log.ts`) y el `instance` de los errores (`app.ts`, `modoDegradado.ts`) usan la función de `@crm/nucleo` (T1-537). Con `http://usuario:clave@servidor/camino?x=1` queda solo `/camino`, con test en los tres lugares.
- El modo degradado sigue cortando la consulta donde la corta el enrutador (T1-523 y T1-526): sus tests pasan sin tocarlos.
- En `recursoDe`, si la plantilla lleva `:` o `*` y no se pudo armar el recurso, lanza el error: la escritura no pasa. Test de `*` y de `pl-:id`. Hoy ninguna ruta es así.
- Un alta, sin `:` ni `*`, sigue como hoy. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; ADR 0019; Ley 25.326, art. 4; REQ-STC-002 y REQ-PLA-003.

## Notas

- **Sensible, prioridad media:** toca el freno del modo degradado. Lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión en las PR #547 y #549, 2026-12-28.
