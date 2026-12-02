---
id: T1-183
titulo: DB: la exportación saltea una tabla ilegible con nombre no exportable y bases de prueba migradas hasta una versión
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Dos seguimientos de `plataforma/db`:

1. Revisión de la PR #190 (T1-152, integrada), bajo: en `src/exportacion.ts`, `leerCatalogo` lanza «no tiene un nombre exportable» por cada tabla cuyo nombre no cumple `IDENTIFICADOR`, sin mirar `legible`. La exportación completa saltea con aviso lo que no puede leer (`sinPermiso`, y lo lista en el manifiesto), pero una tabla ajena e ilegible con un nombre raro la hace fallar entera antes de llegar a ese filtro.
2. Revisión de la PR #195 (T1-166), bajo: T1-180 necesita una base de prueba migrada hasta una versión dada de un esquema (para cargar filas que no cumplen y migrar después). Hoy `crearBaseDePrueba` (`src/pruebas.ts`) solo ofrece `migrar(fuentes)` con todas las migraciones de cada carpeta (`FuenteDeMigraciones` es `{ esquema, carpeta }`), y un módulo tendría que copiar archivos a una carpeta temporal.

## Criterio de aceptación

- `leerCatalogo` controla el nombre solo de las tablas legibles (`tabla.legible && !IDENTIFICADOR.test(...)`); una ilegible con nombre no exportable se saltea y aparece en el manifiesto como las otras sin permiso (técnico 9.2.6: la entrega lista lo que no se exportó). Una legible con nombre no exportable sigue fallando. Test de integración con REQ-PLA-011 en el título para cada caso.
- `BaseDePrueba.migrar` (o una opción de `FuenteDeMigraciones`, solo para pruebas) acepta migrar una fuente hasta una versión dada, inclusive (por ejemplo `{ hasta: "0002" }`), y una segunda llamada sin tope aplica el resto. Test: hasta `0002` deja aplicadas `0001` y `0002`; la llamada siguiente aplica las demás y respeta las huellas de las ya aplicadas. Producción no cambia (el migrador de la API y el worker no usan el tope).
- Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #190 (T1-152): `plataforma/db/src/exportacion.ts`, `leerCatalogo` (el control de `IDENTIFICADOR` después de armar las tablas) y el filtro `sinPermiso` de la exportación completa.
- Revisión de la PR #195 (T1-166): pedido de un `crearBaseDePrueba` que migre hasta una versión para T1-180.
- Técnico 9.2.6; [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); REQ-PLA-011.

## Notas

- Creada por T1-181 (2026-12-01). `requiere_humano: true`: cambia qué sale en la exportación completa de los datos de la concesión (técnico 9.2.6), como T1-152, y la necesita T1-180 (humana).
