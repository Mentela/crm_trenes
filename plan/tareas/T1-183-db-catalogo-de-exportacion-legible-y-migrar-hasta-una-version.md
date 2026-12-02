---
id: T1-183
titulo: DB: la exportación saltea una tabla ilegible con nombre no exportable y bases de prueba migradas hasta una versión
etapa: 1
modulo: plataforma/db
estado: hecha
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
- Plan (T1-183, 2026-12-01): 1) tests de integración primero (REQ-PLA-011) en `lecturaDeExportacion.test.ts` (ilegible con nombre raro se saltea y va a `tablasSinPermiso`; legible con nombre raro sigue fallando) y en `pruebas.test.ts` (tope `hasta`); 2) `leerCatalogo` controla `IDENTIFICADOR` solo si `tabla.legible`; 3) tope por esquema en `migrar` como opción interna `hasta`, que solo pasa `BaseDePrueba.migrar`; 4) `pnpm verificar`.
- Hecho: `src/exportacion.ts` controla el nombre solo de las tablas legibles (técnico 9.2.6); la ilegible se saltea y sale en `excluidos.tablasSinPermiso` con su dueño. `src/pruebas.ts` suma `FuenteDePrueba = FuenteDeMigraciones & { hasta?: string }`: `base.migrar([{ esquema, carpeta, hasta: "0002" }])` aplica hasta la 0002 inclusive y una llamada siguiente sin tope aplica el resto. Por debajo, `migrar` (`src/migrador.ts`) acepta `opciones.hasta` (esquema → `NNNN`), documentada como solo para pruebas: las aplicadas se verifican todas igual (huellas), y un tope que no es la versión de una migración del esquema falla sin aplicar nada. `FuenteDeMigraciones` no cambia y la API y el worker no pasan el tope.
- Tests nuevos: dos en `lecturaDeExportacion.test.ts` y tres en `pruebas.test.ts` (hasta 0002 y después el resto con huellas; tope con una aplicada alterada falla; tope inexistente falla sin crear el esquema). Ningún test existente cambió.
- Revisión: en esta sesión no había herramienta de subagentes; se hizo una pasada con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff (sin hallazgos críticos ni altos). Conviene que la revisión humana (`requiere_humano`) la complete.
