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
| 2026-11-30 | Exportación completa del final de la concesión (ADR 0015) | Aceptado, opción A: rol de solo lectura `crm_exportacion`, trabajo en `apps/worker` y almacén de exportaciones cifrado, sin bloqueo y con vencimiento | Decisión de Lorenzo | ADR 0015, T1-123, T1-124, T1-125, T1-126, T1-61 |
| 2026-11-30 | Credenciales en la exportación completa (revisión de la PR #143) | `eventos.suscripciones.secreto` y toda columna de credenciales quedan siempre fuera del archivo, aun con `incluirReservados`; se excluyen (no se enmascaran) y el manifiesto las lista | Buenas prácticas: un secreto no se entrega en una copia de datos (OWASP Secrets Management); el pliego (técnico 9.2.6) pide datos para continuar el sistema, y quien lo continúe regenera los secretos con cada suscriptor | T1-127, T1-126 |
| 2026-11-30 | Seguimiento de la pantalla de sucesos (revisión de la PR #140) | La pantalla del aviso se corrige en `modulos/sucesos` (T1-131), con el alcance ampliado a la aserción de `apps/web/e2e/sucesos.spec.ts`. La API de prueba va aparte en `apps/web` (T1-132) | Buenas prácticas: los dos lados del contrato cambian en la misma PR (como T1-41 y T1-86); un solo módulo por tarea para lo demás | T1-131, T1-132 |
| 2026-11-30 | Huella de las fotos de las observaciones de bienes (revisión de la PR #153) | Sale de T1-133 y se divide: T1-135 (`modulos/bienes`: `@crm/archivos`, `almacen` opcional en el plugin, sube la foto y guarda la huella del servidor) y después T1-136 (`apps/api`: `registro.ts` pasa el almacén a bienes, y de paso a sucesos, pendiente desde T1-29). No hace falta tarea de `plataforma/archivos`: `subir` ya calcula el SHA-256 y acepta JPEG y PNG. El orden es módulo y después API porque la API no compila si le pasa al plugin un puerto que todavía no acepta | Buenas prácticas: un solo módulo por tarea (CLAUDE.md); ADR 0009 §2 (los puertos los inyecta el punto de composición); mismo orden que T1-29 → API y T1-82 → T1-84. Las dos son humanas: cambian la evidencia de observaciones que caducan (contrato 6.3.5) y lo que se escribe en el almacén COMPLIANCE, y T0-30 inst. 9 impide que una automática dependa de T1-133 | T1-133, T1-135, T1-136 |
| 2026-11-30 | Memoria de `verificarExpediente` en sucesos (revisión de la PR #153) | T1-129 no depende de `plataforma/archivos`: verifica de a un archivo (acotado por `tamanoMaximo`) con tope de archivos y bytes y candado por suceso, en lugar de pedir una huella por streaming al almacén | Buenas prácticas: T0-30 inst. 9 (una automática no depende de una humana); el tope y el candado ya acotan la memoria. La huella por streaming queda como mejora posible de `plataforma/archivos` si hiciera falta | T1-129 |
| 2026-11-30 | Reclasificar un suceso con arrollamiento registrado (revisión de la PR #155) | 409, en lugar de filtrar el historial y el listado por la clasificación vigente | Opción conservadora y reversible: el seguimiento del conductor ya se abrió (CCT LF art. 34) | T1-137 |

## Pendientes de revisar

| Fecha | Tema | Qué se eligió mientras tanto | Por qué queda pendiente | Dónde |
| --- | --- | --- | --- | --- |
| 2026-11-28 | Variables `CONCESION_*` del worker | Sin cambio: `infra/` es archivo de control | Lo tiene que hacer una persona | T1-62 (Notas) |
| 2026-11-28 | «Eximición en riesgo» del pasivo ambiental (T1-79) | Solo se marca; no pasa el pasivo a cargo del concesionario | El implementador no encontró el artículo que define el efecto | T1-79 (Notas) |
| 2026-11-28 | Test «crear y borrar una base en menos de 1 s» (`plataforma/db/src/plantilla.test.ts`) | Sin cambio | Falla bajo carga compartida, sin relación con las PR; decidir si el límite es requisito o se mide en otro lado | REQ-PLA-002 |
| 2026-11-30 | Cuatro ojos para pedir y descargar la exportación completa (revisión de la PR #143) | Otra persona con rol `administracion` de la misma empresa aprueba el pedido antes de que corra; nadie aprueba ni rechaza el propio; descarga solo quien pidió un pedido aprobado y listo | El pliego no dice quién pide ni quién aprueba la entrega (técnico 9.2.6, REQ-PLA-011); se eligió la opción más conservadora y reversible porque el archivo lleva todos los datos reservados de la concesión | T1-61, T1-126 |
| 2026-11-30 | La PR #146 (T1-76) se integra con dos hallazgos medios de datos personales abiertos | Se integra igual (la aprueba una persona) y los corrige T1-133: (1) el cierre y el documento del informe conjunto leen y auditan identidades de ocupantes no incluidos (Ley 25.326, art. 4); (2) la «única oportunidad» (contrato 6.3.5) mira la línea y la clase actuales del bien | Datos personales: la persona que integra #146 y T1-133 decide si alcanza con el seguimiento | T1-76, T1-133 (Notas) |
