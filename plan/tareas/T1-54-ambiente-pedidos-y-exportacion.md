---
id: T1-54
titulo: Ambiente: pedidos de información de la AC con su reloj y exportación ambiental con huellas
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46, T1-56]
requisitos: [REQ-AMB-017, REQ-AMB-021]
requiere_humano: false
---

## Objetivo

Registrar los pedidos de información de la AC con su reloj y armar la respuesta con documentos del repositorio del módulo; exportar todos los antecedentes ambientales en formato abierto con la exportación de `plataforma/db` (T1-56). El envío de la respuesta con constancia es T1-79.

## Criterio de aceptación

- Cada pedido tiene fecha, requirente y plazo y abre un reloj; la respuesta se arma con documentos del módulo, cada uno con su huella, que quedan vinculados al pedido.
- La exportación incluye línea de base con fotos, SGAS, licencias, inspecciones, incidentes, pasivos y reportes, con sus huellas verificables (test que altera un archivo y falla la verificación).
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pedido y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pedido.
- La exportación incluye solo lo que está dentro del alcance de quien la pide (`filtroDeAlcance` en SQL: empresa, línea y ramal), no incluye datos personales reservados (opción por omisión de T1-56) y queda auditada; test con datos de dos empresas y dos ramales: un usuario de una no recibe nada de la otra ni del otro ramal, **tampoco en las tablas hijas** (filtradas por su camino hasta la tabla raíz, con el filtro obligatorio de T1-56, armado con `condicionDeAlcance`).
- Deja REQ-AMB-017 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-79.
- Pasa REQ-AMB-021 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.6.8, 24.1.5 y 24.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): filtro por alcance también en las tablas hijas.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): usa `condicionDeAlcance` de T1-56.
