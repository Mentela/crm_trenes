---
id: T1-402
titulo: Datos de prueba: la aplicación puede leer la marca de pruebas
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-376]
requisitos: []
requiere_humano: true
---

## Objetivo

La carga crea la marca `entorno=pruebas` sin permisos para `crm_app`. Por eso la API no la puede leer, y fuera de producción tiene que arrancar igual cuando la marca es ilegible. Con el permiso, una marca ilegible pasa a ser siempre un error.

## Criterio de aceptación

- Al crear la marca, la carga le da a `crm_app` `USAGE` sobre el esquema `datos_de_prueba` y `SELECT` sobre la tabla, en la misma transacción. Nada más: un test comprueba que `crm_app` no puede escribirla ni borrarla.
- Una base cargada antes de este cambio recibe el permiso al repetir la carga, después de la admisión.
- Los controles de admisión no cambian. `pnpm verificar` en verde.

## Notas

- **Sensible:** toca la marca que separa las bases de prueba de la de producción. Seguimiento de la PR #424.
