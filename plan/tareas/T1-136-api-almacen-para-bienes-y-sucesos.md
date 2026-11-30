---
id: T1-136
titulo: API: pasar el almacén de archivos a los plugins de bienes y de sucesos
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-135]
requisitos: []
requiere_humano: true
---

## Objetivo

`apps/api/src/registro.ts` solo le pasa `almacen` a ambiente. Bienes lo necesita para las fotos de las observaciones (T1-135) y sucesos lo espera desde T1-29 para las evidencias (sin él, `almacenDe` responde 503 `almacen-no-configurado` en la API real; quedó anotado en las Notas de T1-29). Es humana porque cambia qué módulos escriben en el almacén COMPLIANCE, que no se puede vaciar.

## Criterio de aceptación

- En `modulos` de `apps/api/src/registro.ts`, la entrada de bienes pasa a `({ db, almacen, consultasDeRed }) => crearPluginDeBienes({ db: db(), almacen, consultasDeRed })` y la de sucesos a `({ db, almacen, concesion, consultasDeRed }) => crearPluginDeSucesos({ db: db(), almacen, concesion, consultasDeRed })`. `composicion.ts` no cambia: ya arma un solo `crearAlmacen(configuracion.archivos)`.
- El comentario del puerto `almacen` en `Puertos` deja de decir que es solo para las evidencias.
- Test en `apps/api` (junto a los de composición o registro) que verifica que los plugins de bienes, sucesos y ambiente reciben el mismo almacén del punto de composición, sin MinIO (un almacén de prueba).

## Fuentes

- Revisión de la PR #153 (T1-128), 2026-11-30.
- ADR 0009 §2; T1-29 (Notas: «`apps/api/src/registro.ts` todavía no pasa `almacen` a `crearPluginDeSucesos`»); T1-60.

## Notas

- Creada por T1-128 (2026-11-30). Depende de T1-135 porque `crearPluginDeBienes` tiene que aceptar `almacen` antes de que la API se lo pase (si no, no compila).
