---
id: T1-565
titulo: Bienes: el cierre manual guarda siempre la huella del archivo encontrado
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-557]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Seguimientos de [T1-536](T1-536-bienes-salida-para-una-foto-que-esta-en-el-almacen-y-no-se-puede-asentar.md). Si el archivo que está en el almacén no tiene metadato y es más largo que el registrado, el cierre manual no calcula su huella y la auditoría no dice qué archivo se encontró. Además hay textos inexactos y cinco controles que se pueden quitar sin que falle un test.

## Criterio de aceptación

- **La huella no falta.** En la rama `sin-huella`, `buscarEnElAlmacen` (`conciliacionDePdfsDelActa.ts`) lee con el tope de `intencion.tamano`: que lea hasta el máximo, como la otra rama, también para los PDF. La auditoría lleva la huella y el tamaño. No cambia qué se cierra.
- **Textos** de `SPEC.md`, OpenAPI y la nota de T1-536: las causas de una huella en `null`; que con más de 100 versiones da siempre 503; que con otro contenido y metadato no se mira el historial y se cierra bien.
- **Un test que falle si se quita cada uno de estos controles:** la huella recalculada, y no el metadato, en `porQueNoSeAsienta`; `metadato !== foto.huella`; que la versión leída sea la que se miró; `esTextoGuardable` en el motivo; el plazo de 30 segundos por pedido y no por foto.
- «Qué queda sin cubrir» dice que siguen trabadas la foto que tiene otro contenido con una sola guardada sana al lado, y todas mientras la perdida sea la más reciente. Esto último se destraba al guardar una foto en cualquier línea con el informe abierto.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5 y 6.3.5; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Decidida por la sesión de revisión en la PR #570, 2026-12-28, por delegación. Sin condición de fecha.
