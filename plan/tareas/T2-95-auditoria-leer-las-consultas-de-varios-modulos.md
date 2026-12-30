---
id: T2-95
titulo: Auditoría: leer las consultas de información no publicada de todos los módulos
etapa: 2
modulo: plataforma/auditoria
estado: lista
depende: [T2-94]
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Implementar lo que decida el ADR de [T2-94](T2-94-auditoria-adr-de-la-lectura-de-consultas-de-varios-modulos.md): leer, por usuario y período, quién consultó qué información no publicada.

## Criterio de aceptación

- La lectura cubre las consultas de todos los módulos con los campos que fija el ADR, sin huellas ni parámetros libres (tests con dos módulos).
- Una consulta que no es de información no publicada no sale por acá (test). `historialDelModulo` no cambia.
- Los permisos de base son los del ADR, con tests atendidos con `crm_app`. `SPEC.md` y `docs/arquitectura.md` al día, solo con líneas nuevas en el segundo. `pnpm verificar` en verde.

## Fuentes

- ADR de T2-94; contrato 7.2.10.2; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). Si el ADR se rechaza, se reescribe.
