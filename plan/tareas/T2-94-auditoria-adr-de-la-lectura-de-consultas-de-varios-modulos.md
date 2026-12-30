---
id: T2-94
titulo: Auditoría: prioridad alta: ADR de la lectura de consultas de varios módulos y de sus campos
etapa: 2
modulo: plataforma/auditoria
estado: lista
depende: []
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

El informe de accesos de vinculados necesita leer las consultas auditadas de todos los módulos, y hoy un módulo no lee el historial de otro. Además, `auditarConsulta` no guarda la empresa, la línea ni si la consulta se permitió. **Una consulta auditada no se corrige después,** así que se decide antes de que los módulos empiecen a registrarlas.

## Criterio de aceptación

- **ADR `Propuesta`** en `docs/adr/`, con el número siguiente libre: contexto, opciones, decisión propuesta y consecuencias. No decide ni implementa nada.
- Fija los campos de cada consulta de información no publicada: empresa, línea, tipo de dato, período, versión, si estaba publicado y resultado (permitida o rechazada).
- Compara, como mínimo, un puerto de lectura en `plataforma/auditoria` limitado a esas consultas, sin huellas ni parámetros libres (el que prefiere la sesión de revisión), con que cada módulo publique las suyas como evento y con ampliar `historialDelModulo`.
- Dice quién puede leer por ese puerto, con qué rol de base (ADR 0011 y 0018), y qué datos personales salen (Ley 25.326, arts. 4 y 9).
- Trata el costo de la cabeza única de la cadena: cada lectura auditada la bloquea, y estas son lecturas frecuentes.
- La tarea pasa a `bloqueada` con el ADR en `Propuesta`. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.2.10.2; ADR 0011, 0012 y 0018; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). Se hace en paralelo con esa tarea y antes de T2-92.
