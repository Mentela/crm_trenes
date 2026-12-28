---
id: T1-523
titulo: API: un cuerpo que no es UTF-8 válido responde 400
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-520]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Un cuerpo JSON escrito en otra codificación se guarda cambiado y sin aviso. La sesión de revisión lo probó: con «Razón» en Latin-1, la API responde 201 y guarda la palabra con un carácter de reemplazo (U+FFFD) en lugar de la «ó». Es el mismo daño que cierra [T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md), por otra vía: al leer el cuerpo, los bytes que no son UTF-8 se reemplazan antes de que el control de textos los vea. Los registros después no se editan (contrato 24.3.3). **Tiene que estar antes de cargar datos reales, de cualquier módulo,** sobre todo si los carga un programa y no las pantallas.

## Criterio de aceptación

- Un cuerpo JSON con bytes que no son UTF-8 válido responde 400 en todas las rutas, sin guardar nada en las tablas, la auditoría ni el outbox. El error dice qué pasa y no repite lo recibido, tampoco en el log.
- Va en el mismo orden que el 400 de un JSON mal escrito: sin permiso sigue siendo 401 o 403, y los topes de tamaño y de subidas no cambian.
- Un cuerpo que trae de verdad el carácter U+FFFD, bien escrito en UTF-8, se acepta.
- Un cuerpo que declara otra codificación en `Content-Type` no se guarda cambiado: se rechaza, y la nota dice con qué código.
- La nota dice qué pasa hoy con esos bytes en la dirección y en la consulta. Si alguno llega cambiado a la base, también se rechaza.
- Un cuerpo grande no se lee dos veces ni ocupa el doble de memoria sin necesidad: la nota lleva la medición.
- Tests por ruta, vistos en rojo antes, con Latin-1, una secuencia cortada al final y una inválida en el medio. El OpenAPI no cambia, salvo que falte el 400. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; RFC 8259, 8.1 (JSON se intercambia en UTF-8); REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad media. Ya pasaba antes de T1-520.
- Pedida por la sesión de revisión en la PR #535, 2026-12-25.
