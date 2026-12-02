---
id: T1-95
titulo: Ambiente: presentaciones a la AC con fechas válidas y coherentes, sin estados que vuelvan atrás
etapa: 1
modulo: modulos/ambiente
estado: hecha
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
- Plan (T1-95): (1) `presentadaEn` se valida parte por parte (fecha con `fechaValida`, hora < 24, minutos y segundos < 60, zona entre -12:00 y +14:00) en `src/dominio/presentaciones.ts`, porque `new Date` corre el 31/11 o las 24:00 al día siguiente; (2) `estadoDelAviso` en `src/dominio/versiones.ts`: una presentación posterior a la TdP deja el reloj «cumplido» tarde, y los relojes de la línea de base (`aplicacion/reloj.ts`) y del SGAS (`aplicacion/vencimientos.ts`) avisan «vencido» igual; (3) `exigirPresentadaParaResolver` (409 `version-sin-presentar`) en `registrarActoDeLaAc`; (4) migración nueva `0013-ciclo-de-las-versiones-ante-la-ac.sql` con triggers.
- Hecho: una fecha inexistente responde 422 `presentacion-invalida` y no guarda presentación, auditoría ni evento. La presentación tardía queda `aTiempo: false` (respuesta y evento) y el reloj avisa «vencido» aunque corra después de ella; una fecha futura sigue rechazándose. La base (0013): una versión nace `congelada` y sin presentar; pasa a `presentada` solo con su presentación registrada con la misma fecha; a `aprobada`/`observada` solo con el acto de ese resultado; el estado no vuelve atrás (42501); el acto exige la presentación registrada de esa versión y no es anterior a su día argentino (23514). `exigirPresentable` ahora responde `version-ya-resuelta` antes que `version-ya-presentada` (una resuelta siempre está presentada).
- Tests que cambiaron de preparación por la decisión de dominio (la AC no resuelve lo no presentado): en `src/http/versiones.test.ts`, `src/http/pasivosDetectados.test.ts`, `src/http/presentaciones.test.ts` y `src/db/versiones.test.ts` los escenarios que registraban un acto sin presentación ahora presentan primero; por ese paso extra, los números de `version` esperados suben uno y la auditoría esperada suma `presentar`. Ningún assert se aflojó.
- No se agregó trigger para `versiones_sgas.presentada_en` (que coincida con su presentación registrada): dos tests existentes (`src/db/documentos.test.ts` y `src/http/documentos.test.ts`, de antes de T1-78) simulan la presentación escribiendo esa columna; queda para otra tarea si se quiere.
- Verificación: `src/dominio/presentaciones.test.ts`, `src/dominio/versiones.test.ts`, `src/db/estadosDeVersiones.test.ts`, `src/http/presentaciones.test.ts` y `src/http/presentacionesFueraDePlazo.test.ts` (REQ-AMB-003 y REQ-AMB-004 en el título) y `pnpm verificar` en verde. Sin pantallas.
