---
id: T1-22
titulo: Sucesos: alta y edición del suceso con ubicación por ConsultasDeRed, auditoría, eventos y rutas HTTP
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-04, T1-19, T1-21]
requisitos: [REQ-SUC-001, REQ-SUC-002]
requiere_humano: false
---

## Objetivo

Primer caso de uso del módulo: alta y edición del suceso en una transacción que valida la ubicación con el puerto `ConsultasDeRed`, abre los relojes que corresponden, audita y publica el evento (outbox). Incluye sus rutas HTTP.

## Criterio de aceptación

- La fábrica del módulo recibe `{ consultasDeRed }` (ADR 0009 §2); el caso de uso consulta tramo y alcance dentro de su transacción con la fecha del suceso, y una ubicación fuera de la concesión queda marcada en el suceso.
- Los tests usan una implementación en memoria de `ConsultasDeRed` escrita en el propio módulo; la base es la real.
- El suceso no pasa a «informado» mientras falte alguno de los once datos sin «no aplica» con fundamento.
- Publica `sucesos.suceso_registrado` y `sucesos.suceso_actualizado` con tipo, gravedad, empresa, línea, ramal, km y marcas (incendio, derrame, daño ambiental), sin datos personales reservados.
- Rutas de alta, edición, consulta y listado con `config.permiso`, esquema, RFC 9457 y OpenAPI. `config.permiso` solo comprueba que algún rol permite la acción: el listado filtra en SQL con `filtroDeAlcance`, y en la consulta y la edición el caso de uso carga el suceso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir. El alta toma la empresa del usuario autenticado (nunca del cuerpo) y rechaza un ramal o una línea fuera del alcance de quien lo carga. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza).
- Test de integración con un usuario de otra empresa y uno de otro ramal: reciben 404 al consultar o editar el suceso, no lo ven en el listado, y el alta en un ramal fuera de su alcance se rechaza.
- Pasa REQ-SUC-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/rutas.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/flujo.test.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
