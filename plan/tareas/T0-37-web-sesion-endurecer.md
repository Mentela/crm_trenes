---
id: T0-37
titulo: Web: cierre de sesión honesto y defensas del login
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-13]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Cerrar las observaciones de la revisión adversarial de T0-13 (PR #23): que la web no diga «Cerraste la sesión» cuando el acceso único de Keycloak sigue abierto, y sumar las defensas en profundidad que quedaron como bajas.

## Criterio de aceptación

- REQ-PLA-006: si `signoutRedirect` falla y solo se borra la sesión local, la pantalla de acceso muestra otro motivo (`cierre-incompleto`) con un aviso de alerta («No pudimos cerrar la sesión en el acceso único: reintentá o cerrá el navegador») y un botón para reintentar. Nunca el mensaje de salida exitosa (test).
- `rutaDeRetorno` nunca devuelve una ruta relativa al protocolo: casos `/..//otro.example/x`, `/.//otro.example`, `/%2e%2e//otro.example` y `/\otro.example` devuelven «/» (test).
- El cliente HTTP adjunta `Authorization: Bearer` solo a rutas del mismo origen bajo `/api/`; con una URL absoluta de otro origen no manda el token (test).
- `signinRedirect` lleva `nonce` (o queda escrita en las notas la decisión de usar solo PKCE, con el motivo).
- El botón de salir no queda ocupado al volver con «atrás» desde Keycloak (bfcache): mismo efecto `pageshow` que ya usa la pantalla de acceso, sacado a un hook compartido (test).
- El aviso de la pantalla de acceso se anuncia en lectores de pantalla aunque exista desde la carga (enfocado al montar o región `aria-live` que se llena después).
- El pie de la pantalla de acceso no muestra texto de desarrollo («en construcción, etapa 0») fuera del modo desarrollo.

## Fuentes

- Revisión adversarial de la PR #23 (observación media sobre `apps/web/src/sesion/sesion.ts` y bajas sobre `retorno.ts`, `api.ts`, `Shell.tsx`, `Acceso.tsx`).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-13.
- Si para cuando se tome ya está el marco nuevo (T0-32/T0-35), el arreglo del botón de salir va en el menú de cuenta en lugar de la banda vieja. Las áreas táctiles de 44 px las cubre T0-19.
