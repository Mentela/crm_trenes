---
id: T1-95
titulo: Ambiente: presentaciones a la AC con fechas válidas y coherentes, sin estados que vuelvan atrás
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-78]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #103 (T1-78) en la presentación de la línea de base y del SGAS a la AC.

## Criterio de aceptación

- `presentadaEn` se valida con `fechaValida`: una fecha que no existe (por ejemplo 2026-11-31) responde 422 y no se guarda corrida (test REQ-AMB-003).
- La presentación del SGAS con fecha posterior a la TdP queda marcada como fuera de plazo y no oculta el incumplimiento del anexo IV 5.5; una fecha futura se rechaza (test REQ-AMB-004).
- La base impide que el estado de una versión vuelva atrás y que haya una resolución de la AC sin presentación previa de esa versión (triggers y tests), salvo la decisión de la persona de abajo.
- **Decisión de dominio (Lorenzo, 2026-11-28):** la AC no puede resolver una versión que no se le presentó por el CRM. La base lo rechaza: una resolución exige una presentación previa registrada de esa misma versión (test que intenta resolver una versión sin presentación y espera el rechazo).
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md) (REQ-AMB-003 y REQ-AMB-004; los cierra T1-78)
- Anexo IV 5.5

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #103 (comentarios de revisión en la PR).
- `requiere_humano: true`: presentaciones ante la autoridad con efecto legal, como T1-78.
