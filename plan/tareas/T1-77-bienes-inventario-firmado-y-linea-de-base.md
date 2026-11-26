---
id: T1-77
titulo: Bienes: inventario inicial firmado en el acta de TdP y línea de base de los dos primeros años
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-76]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Congelar el inventario inicial con las constancias de firma del acta de TdP y comparar contra él durante los dos primeros años. Fija el escudo del contrato 9.6.7: lo aprueba una persona.

## Criterio de aceptación

- El inventario se congela en una versión fechada con la huella de su contenido y las constancias de firma de las tres partes; los bienes en discrepancia salen así; después no se modifica y la verificación detecta una alteración.
- Dados un bien y una fecha se obtienen su estado inicial y el actual; solo un estado peor se marca «deterioro respecto del inicio».
- Un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda señalado no sancionable con la cita del 9.6.7.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del inventario o el reclamo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del inventario o el reclamo.
- Pasa REQ-BIE-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 5.4.2, 9.6.7 y 1.1.1.158; circular 5, consultas 121 a 125

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
