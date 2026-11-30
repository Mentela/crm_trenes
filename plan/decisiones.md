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

## Pendientes de revisar

| Fecha | Tema | Qué se eligió mientras tanto | Por qué queda pendiente | Dónde |
| --- | --- | --- | --- | --- |
| 2026-11-28 | Variables `CONCESION_*` del worker | Sin cambio: `infra/` es archivo de control | Lo tiene que hacer una persona | T1-62 (Notas) |
