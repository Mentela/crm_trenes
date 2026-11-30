# Registro de decisiones del desarrollo automático

Lo lleva la sesión del orquestador, que es la única que crea o modifica tareas y ADRs. La sesión de revisión le pasa por mensaje lo que haga falta.

## Cómo se decide (Lorenzo, 2026-11-28)

Las decisiones de diseño o de dominio que aparecen durante el desarrollo se toman sin frenar el ciclo. El fundamento se busca en este orden:

1. **Los pliegos** (`docs/fuentes/` y los requisitos de `plan/requisitos/`). Ante una duda de interpretación, se elige la lectura literal o la más exigente con el concesionario.
2. **Las buenas prácticas**: los ADR aceptados, `docs/arquitectura.md`, los estándares del repo y las skills de delta4c-dev (api, ui, revisión).
3. **Internet** (normas, documentación oficial, práctica del sector), si lo anterior no alcanza.

Si ninguno da un fundamento claro, se elige la opción más conservadora y reversible, se anota abajo como **pendiente de revisar** y se sigue. Lorenzo revisa los pendientes al cerrar cada etapa o el proyecto.

Siguen siendo de una persona, sin excepción: integrar las PR con `requiere-humano` (incluidas las de plan y ADR), los archivos de control (`.claude/`, `.github/`, `herramientas/`, `infra/`, `docker-compose.yml`, `package.json` de la raíz) y la aceptación de los ADR.

## Decisiones tomadas

| Fecha | Tema | Decisión | Fundamento | Dónde |
| --- | --- | --- | --- | --- |
| 2026-11-28 | Calificación vigente de una obra de arte (REQ-RED-018) | La vigente a una fecha es la última **anterior** a ese día; una inspección del mismo día rige desde el siguiente | Pliego: lectura literal del criterio del requisito | T1-100 |
| 2026-11-28 | Tipo de los pasos a nivel de Urquiza (REQ-RED-013) | «Paso a nivel» se carga con tipo y carácter «sin dato» para relevar; «eje de estación» no es un paso a nivel | Pliego: PBCP Urquiza anexo 1 p. 40–53 | T1-100 |
| 2026-11-28 | Ramales en el selector de alcance | ADR 0014, opción A: el catálogo entra a `ProveedorAlcance` por prop; `@crm/ui` no conoce módulos | Buenas prácticas: ADR 0010 (la plataforma no importa módulos) y REQ-PLA-006 (mínimo privilegio) | ADR 0014, T1-98, T1-63 |
| 2026-11-28 | Roles reservados en la web (T1-86) | El alcance de T1-86 se amplía a `plataforma/ui/src/sesion` para mantener el test espejo REQ-PLA-006 | Buenas prácticas: los dos lados del contrato cambian en la misma PR | T1-86 |
| 2026-11-28 | Contrato de eventos y designaciones (ADR 0012) | Aceptado | Decisión de Lorenzo | ADR 0012 |
| 2026-11-28 | Resolución de la AC sin presentación previa (T1-95) | La base rechaza resolver una versión que no se presentó por el CRM | Decisión de Lorenzo | T1-95 |
| 2026-11-30 | T1-41 bloqueada por el test de composición del worker | Se amplía su alcance a `apps/worker/src/composicion.test.ts` (solo las dos expectativas de la lista compuesta) | Buenas prácticas: los dos lados del contrato cambian en la misma PR (como T1-86) | T1-41 |
| 2026-11-30 | Rol reservado no habilitado en la API | 403 con código `rol-reservado-no-habilitado` en lugar de 401 | Buenas prácticas: RFC 9110, 401 es falta de autenticación válida y 403 es autenticado sin permiso | T1-112, T1-113, T1-109, T1-103 |
| 2026-11-30 | Quién cambia el 401 por el 403 del rol reservado (revisión de la PR #126) | El 403 lo lanza `plataforma/identidad` en T1-112 (humana); el contrato lo fijan los consumidores automáticos T1-113 (`@crm/ui`: cliente y cola, que retiene los pedidos) y T1-109 (`apps/web`), y T1-112 y T1-103 dependen de ellos | Buenas prácticas: un solo módulo por tarea; T0-30 inst. 9 (ninguna automática depende de una humana); ADR 0012 §1 aplicado por analogía | T1-112, T1-113, T1-109, T1-103 |

## Pendientes de revisar

| Fecha | Tema | Qué se eligió mientras tanto | Por qué queda pendiente | Dónde |
| --- | --- | --- | --- | --- |
| 2026-11-28 | Variables `CONCESION_*` del worker | Sin cambio: `infra/` es archivo de control | Lo tiene que hacer una persona | T1-62 (Notas) |
| 2026-11-28 | «Eximición en riesgo» del pasivo ambiental (T1-79) | Solo se marca; no pasa el pasivo a cargo del concesionario | El implementador no encontró el artículo que define el efecto | T1-79 (Notas) |
| 2026-11-28 | Test «crear y borrar una base en menos de 1 s» (`plataforma/db/src/plantilla.test.ts`) | Sin cambio | Falla bajo carga compartida, sin relación con las PR; decidir si el límite es requisito o se mide en otro lado | REQ-PLA-002 |
| 2026-11-30 | «Dos (2) días» del aviso de demandas de convenios (Acuerdo Marco art. 7, anexo 4 de los PBCP) | Se cuentan 48 h corridas desde la recepción | Validar con el asesor o Seguridad Operacional si son días corridos, hábiles o 48 h | T1-32; REQ-SUC-029 |
| 2026-11-30 | Recurrencia en el «mismo km» y en el paso a nivel (SO-PE-001 V.2.1, V.2.6 y V.3.3.7) | Mismo km = km entero de la progresiva; paso a nivel = el paso dentro de 100 m sin otro más cercano; sin escenario de peaje, se usa el más alto | Validar con el asesor o Seguridad Operacional | T1-35 |
| 2026-11-30 | Vencimiento del parte diario y remisión del registro semestral (técnico 8.4.1; contrato 7.6.5.1) | El parte del día D vence al terminar D+1; el registro semestral se remite a los 30 días del cierre del semestre | Validar con el asesor o Seguridad Operacional | T1-36; REQ-SUC-014, REQ-SUC-018 |
