# Arquitectura del CRM ferroviario

Estado: Propuesta (stack aceptado el 2026-11-26) · Última revisión: 2026-11-26 · Responsable: Lorenzo

## Contexto

Sistema de gestión para el concesionario de las líneas Belgrano, San Martín y Urquiza (licitación 504/2-0004-LPU26). Cubre lo que los pliegos piden registrar, controlar, calcular, informar o publicar: 16 módulos propios, integración con el sistema de control de trenes (STC) de Belgrano Cargas e integración con un ERP argentino para contabilidad, impuestos y sueldos. El relevamiento completo está en [docs/fuentes](fuentes/) y el plan de construcción en [docs/fuentes/plan_de_construccion.md](fuentes/plan_de_construccion.md).

- **Usuarios**: el concesionario (centro de control, Vía y Obras, Seguridad Operacional, Comercial, Administración), sus subcontratistas por ramal, los operadores con acceso abierto y la CNRT con acceso de solo lectura. Unos cientos de usuarios al principio; miles de registros de posición por hora.
- **Criticidad**: el sistema de tráfico tiene que estar operativo desde la toma de posesión (técnico 9.1.3), 24 horas, con procedimientos documentados para operar sin sistema (9.2.2). Todo registro se conserva durante la concesión y 10 años más (contrato 24.3.3): unos 60 años.
- **Fuera de alcance**: las funciones de seguridad vital (emitir la AUV, frenar trenes) quedan en el STC. Nosotros registramos, planificamos y supervisamos.

## Decisiones principales

| Área             | Decisión                                                                                             | ADR                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Estilo           | Monolito modular en TypeScript: un despliegue, un paquete por módulo, límites controlados por CI     | [0001](adr/0001-monolito-modular-typescript.md)   |
| Base de datos    | PostgreSQL 17 + PostGIS, un esquema por módulo, acceso con Kysely y migraciones SQL                  | [0002](adr/0002-postgresql-esquema-por-modulo.md) |
| Eventos y tareas | Outbox en la misma transacción + pg-boss                                                             | [0003](adr/0003-eventos-outbox-pg-boss.md)        |
| Identidad        | OIDC con Keycloak; roles por empresa, línea y ramal; CNRT solo lectura                               | [0004](adr/0004-identidad-oidc-keycloak.md)       |
| Frontend         | React + Vite + TanStack Router y Query + MapLibre, design system con Impeccable                      | [0005](adr/0005-frontend-react-impeccable.md)     |
| Calidad          | Biome, Vitest, PostgreSQL real en tests, Playwright, compuerta y revisión del plugin delta4c-dev     | [0006](adr/0006-calidad-y-compuertas.md)          |
| Construcción     | Plan raíz en el repo, ciclo multiagente con worktrees, PR a `desarrollo`                             | [0007](adr/0007-construccion-multiagente.md)      |
| Escalado         | Vertical, sin estado en memoria desde el día uno                                                     | [0008](adr/0008-escalado.md)                      |
| Archivos         | Almacenamiento compatible con S3 con bloqueo de objetos (MinIO en desarrollo)                        | [0002](adr/0002-postgresql-esquema-por-modulo.md) |
| Hosting          | Contenedores en la nube con base gestionada y réplica en otra zona. País: **pendiente** (Ley 25.326) | —                                                 |

## Componentes

```mermaid
flowchart LR
  subgraph Clientes
    WEB[Web React] --- PWA[PWA de campo]
    EXT[Sistemas externos y CNRT]
  end
  subgraph Monolito["apps/api (un proceso)"]
    API[Rutas HTTP por módulo]
    subgraph Modulos["modulos/*"]
      M1[sucesos] -.evento.-> M2[regulatorio]
      M3[trafico] -.evento.-> M4[peaje]
    end
    subgraph Plataforma["plataforma/*"]
      NUC[nucleo] --- DB[db] --- AUD[auditoria] --- EVT[eventos]
      IDN[identidad] --- PLZ[plazos] --- RED[red] --- ARC[archivos] --- INF[informes]
    end
    API --> Modulos --> Plataforma
  end
  WORKER[apps/worker: pg-boss] --> Plataforma
  Plataforma --> PG[(PostgreSQL + PostGIS)]
  ARC --> S3[(S3 con object lock)]
  IDN --> KC[Keycloak]
  EVT --> ADP[Adaptadores: STC, ERP, firma digital, BIM, webhooks]
  WEB --> API
  EXT --> API
```

## Estructura de carpetas

```text
apps/
├── api/                 # Fastify: monta las rutas de cada módulo, salud, OpenAPI
├── worker/              # pg-boss: despachador del outbox, relojes, informes programados
└── web/                 # React + Vite: shell, design system, pantallas por módulo
plataforma/              # esqueleto común: lo define una persona, los módulos lo usan
├── nucleo/              # errores RFC 9457, ids, reloj inyectable
├── db/                  # pool, Kysely, migrador por esquema, helpers de tests
├── auditoria/           # registro encadenado e inalterable
├── eventos/             # outbox, pg-boss, webhooks firmados
├── identidad/           # OIDC, roles por empresa/línea/ramal, autorización por recurso
├── plazos/              # feriados, días hábiles y bancarios, relojes con vencimiento
├── red/                 # ramales, km como fuente de verdad, geometría PostGIS
├── archivos/            # S3 con object lock, huellas
├── ui/                  # design system «Informe de gestión», `pedir` y contextos de lectura de las pantallas
└── informes/            # plantillas versionadas → PDF
modulos/<modulo>/        # vertical slice: SPEC.md, dominio/, aplicacion/, http/, db/, web/, tests
├── src/contratos.ts     # lo ÚNICO que otro módulo puede importar (eventos y tipos públicos)
plan/                    # plan raíz: etapas, requisitos, tareas (lo leen personas y agentes)
docs/                    # arquitectura, ADRs, fuentes del relevamiento, specs
herramientas/            # chequeo de límites, trazabilidad, próximas tareas
```

Ejemplo canónico de cada patrón: [plataforma/nucleo/src/errores.ts](../plataforma/nucleo/src/errores.ts) (errores), [apps/api/src/salud.ts](../apps/api/src/salud.ts) (ruta con test). Cada etapa 0 agrega el suyo y lo anota acá.

- Integración con un servicio externo, con test contra el servicio real en Docker (S3/MinIO): [plataforma/archivos/src/almacen.ts](../plataforma/archivos/src/almacen.ts) y [almacen.test.ts](../plataforma/archivos/src/almacen.test.ts), con el servicio levantado por el propio test ([pruebas.ts](../plataforma/archivos/src/pruebas.ts): contenedor por corrida en un puerto libre, así corre igual en CI y en cualquier worktree). Evidencias: `subir` con huella SHA-256 y bloqueo en modo compliance; el módulo guarda clave, versión y huella en su esquema.
- Migraciones por esquema: [plataforma/db/src/migrador.ts](../plataforma/db/src/migrador.ts) (`<paquete>/db/migraciones/NNNN-descripcion.sql`, inmutables una vez aplicadas; `pnpm --filter @crm/db db:migrar`).
- Transacción y test de integración contra una base efímera: [plataforma/db/src/transacciones.test.ts](../plataforma/db/src/transacciones.test.ts) (`crearBaseDePrueba()` de `@crm/db/pruebas` en `beforeAll`, `cerrar()` en `afterAll`; `enTransaccion()` reusa la transacción si ya hay una).
- Preparar algo una sola vez por servidor sin carreras entre procesos (T0-16): [plataforma/db/src/plantilla.ts](../plataforma/db/src/plantilla.ts) (lock consultivo para las sesiones de la misma base, construcción con nombre provisorio y `rename` para las de bases distintas, reintento ante 55006) y su test de concurrencia [plantilla.test.ts](../plataforma/db/src/plantilla.test.ts). Las bases efímeras se clonan de `crm_plantilla_pruebas`, que ya trae PostGIS.
- Roles de base separados (T0-40, [ADR 0011](adr/0011-roles-de-base-separados.md)): se migra con la credencial de `crm_migrador` (`DATABASE_URL_MIGRACION`, [credenciales.ts](../plataforma/db/src/credenciales.ts); `migrarMonorepo(raiz)`) y la aplicación (`crm_app`) solo pregunta `migracionesPendientes(pool, raiz)`. Cada migración otorga a `crm_app` lo que necesita con `plataforma.otorgar_a_app(...)`, `otorgar_ejecucion_a_app(...)` u `otorgar_por_defecto_a_app(...)` ([otorgamientos.ts](../plataforma/db/src/otorgamientos.ts), con su test [otorgamientos.test.ts](../plataforma/db/src/otorgamientos.test.ts)); `auditoria` nunca usa privilegios por defecto. Los tests migran con `base.migrar(...)` (como `crm_migrador`) y prueban lo que ve la aplicación con `base.poolApp`; solo [rolesDePrueba.ts](../plataforma/db/src/rolesDePrueba.ts) crea roles.

Dominio puro con calendario y hora inyectados (T0-05): [plataforma/plazos/src/reloj.ts](../plataforma/plazos/src/reloj.ts) (reloj de un plazo: vencimiento, aviso y estado) y [plataforma/plazos/src/calendarios.ts](../plataforma/plazos/src/calendarios.ts) (días hábiles administrativos y bancarios, con feriados cargables por año). Un módulo que cuenta un plazo usa `@crm/plazos` con el calendario que dice su cláusula; nunca suma días a mano.

Web (T0-10): componente base con sus estados y test de componente [apps/web/src/componentes/Tabla.tsx](../apps/web/src/componentes/Tabla.tsx) (con `componentes.test.tsx`), lógica de pantalla pura [apps/web/src/logica/plazo.ts](../apps/web/src/logica/plazo.ts), tokens [apps/web/src/estilo/tokens.css](../apps/web/src/estilo/tokens.css) (los verifica `tokens.test.ts`), página con consulta y estados [apps/web/src/paginas/Panorama.tsx](../apps/web/src/paginas/Panorama.tsx) y e2e con axe a 375 y 1280 px [apps/web/e2e/shell.spec.ts](../apps/web/e2e/shell.spec.ts). Contexto de diseño: [apps/web/PRODUCT.md](../apps/web/PRODUCT.md) y [apps/web/DESIGN.md](../apps/web/DESIGN.md).

Áreas táctiles en la web (T0-19): un tamaño que cambia con el dispositivo se redefine en el token, no en el componente: el bloque `@media (pointer: coarse), (max-width: 959px)` de [apps/web/src/estilo/tokens.css](../apps/web/src/estilo/tokens.css) lleva botón, botón chico y campo a `--area-tactil` (44 px). Todo control nuevo toma su alto de esos tokens; el e2e que mide las áreas a 375 px y el tamaño visual a 1280 px es [apps/web/e2e/tactil.spec.ts](../apps/web/e2e/tactil.spec.ts).

Sesión y guardas en la web (T0-13): [apps/web/src/sesion/sesion.ts](../apps/web/src/sesion/sesion.ts) (OIDC con PKCE contra el realm `crm` con `oidc-client-ts`, refresco y vencimiento), cliente HTTP con el token [apps/web/src/api.ts](../apps/web/src/api.ts) (`pedir`: Bearer, un reintento tras renovar ante un 401), guardas de ruta [apps/web/src/sesion/guardas.ts](../apps/web/src/sesion/guardas.ts) (`exigirSesion` en el layout `_app`; una ruta de escritura usa `exigirEscritura` en `beforeLoad`, como `/modulos/$slug/nuevo` en `rutas.tsx`) y `<Escritura>` de [apps/web/src/sesion/contexto.tsx](../apps/web/src/sesion/contexto.tsx) alrededor de toda acción de escritura (la CNRT no la ve). Los e2e entran con el Keycloak de prueba [apps/web/e2e/oidc-falso.ts](../apps/web/e2e/oidc-falso.ts) (usuarios del realm de desarrollo, sin Keycloak en CI); `conSesionIniciada()` para los que no son del journey de acceso.

Marco tipo panel de la web (T0-32): cada ruta con pantalla declara en `staticData` su tramo de las migas y su ancho (`miga`, `ancho: "lectura" | "completo"`; ver `rutas.tsx`), y la shell los resuelve con las funciones puras de [apps/web/src/logica/migas.ts](../apps/web/src/logica/migas.ts) sobre `useMatches()`. Una ruta nueva de un módulo suma su `staticData` y no toca el shell. La barra lateral ([apps/web/src/shell/Lateral.tsx](../apps/web/src/shell/Lateral.tsx)) deja preparados los lugares del selector de alcance (T0-33) y de la cuenta (T0-35); la cabecera ([apps/web/src/shell/Cabecera.tsx](../apps/web/src/shell/Cabecera.tsx)), el del menú de comandos (T0-34). El e2e del marco a 375 y 1280 px es [apps/web/e2e/marco.spec.ts](../apps/web/e2e/marco.spec.ts).

Alcance de trabajo en la web (T0-33): la línea y el ramal elegidos viven en un solo contexto, [apps/web/src/alcance/contexto.tsx](../apps/web/src/alcance/contexto.tsx) (`ProveedorAlcance` en el shell; las rutas, las migas y el selector leen `useAlcance().actual`), con las opciones que permite el login calculadas por las funciones puras de [apps/web/src/alcance/alcance.ts](../apps/web/src/alcance/alcance.ts) a partir de los claims `lineas` y `ramales` (`alcanceDesdeToken`, mínimo privilegio como `usuarioDesdeClaims`). Es interfaz: la API filtra igual con `filtroDeAlcance`. Lo elegido se guarda por usuario en el navegador ([apps/web/src/alcance/guardado.ts](../apps/web/src/alcance/guardado.ts)) y se valida contra lo permitido al leerlo. Popover con combobox y listbox (`aria-activedescendant`): [apps/web/src/shell/SelectorDeAlcance.tsx](../apps/web/src/shell/SelectorDeAlcance.tsx), con su e2e de teclado y axe en [apps/web/e2e/alcance.spec.ts](../apps/web/e2e/alcance.spec.ts).

Menú de comandos de la web (T0-34): un comando es un dato (`Comando` de [apps/web/src/comandos/comandos.ts](../apps/web/src/comandos/comandos.ts): grupo, título, palabras clave, `destino` o `ejecutar`, y `escritura: true` si crea o cambia algo) y la búsqueda, el orden y el filtro de solo lectura son funciones puras de ese archivo. Los del marco salen de [apps/web/src/comandos/marco.ts](../apps/web/src/comandos/marco.ts); los de un módulo entran con `registrarComandos` de [apps/web/src/comandos/registro.ts](../apps/web/src/comandos/registro.ts), que llama el montaje (`apps/web/src/modulos.ts`, ADR 0010) con lo que exporte el módulo: el módulo no toca el menú. Diálogo con combobox y listbox agrupado: [apps/web/src/shell/MenuDeComandos.tsx](../apps/web/src/shell/MenuDeComandos.tsx), con su e2e en [apps/web/e2e/comandos.spec.ts](../apps/web/e2e/comandos.spec.ts).

Feedback de la web (T0-35): un aviso flotante (toast) se dispara con la API única `avisar({ titulo, detalle, tono })` de [apps/web/src/avisos/avisos.ts](../apps/web/src/avisos/avisos.ts), desde cualquier pantalla y sin montar nada propio; la pila `<Avisos />` ([apps/web/src/avisos/Avisos.tsx](../apps/web/src/avisos/Avisos.tsx)) está una sola vez en la raíz de las rutas, junto con la barra de progreso de navegación ([apps/web/src/shell/BarraDeProgreso.tsx](../apps/web/src/shell/BarraDeProgreso.tsx), que lee `status` del router). Toda carga se dibuja con la pieza base [apps/web/src/componentes/Esqueleto.tsx](../apps/web/src/componentes/Esqueleto.tsx) (como en `Panorama.tsx`), nunca con un spinner de página. Un estado compartido de la página que no es del servidor (el tema, los avisos) es un almacén chico con `useSyncExternalStore`, como [apps/web/src/shell/tema.ts](../apps/web/src/shell/tema.ts). Menú con el patrón menu de ARIA: [apps/web/src/shell/MenuDeCuenta.tsx](../apps/web/src/shell/MenuDeCuenta.tsx); e2e en [apps/web/e2e/cuenta.spec.ts](../apps/web/e2e/cuenta.spec.ts).

Sesión endurecida en la web (T0-37): lo que pasa cuando el navegador restaura una página de su caché (bfcache, al volver con «atrás» desde Keycloak) se maneja con [apps/web/src/componentes/useVueltaDeCache.ts](../apps/web/src/componentes/useVueltaDeCache.ts), no con un `pageshow` propio en cada pantalla (lo usan el acceso y el menú de cuenta). El token de la sesión solo va a rutas del mismo origen bajo `/api/` (`esRutaDeLaApi` de [apps/web/src/api.ts](../apps/web/src/api.ts)); una pantalla que pida a otro origen usa `pedir` igual y no filtra el token. Un cierre de sesión que no llegó a Keycloak nunca se confirma: va al acceso con `motivo=cierre-incompleto` ([apps/web/src/sesion/sesion.ts](../apps/web/src/sesion/sesion.ts)).

Identidad y permisos (T0-06): [plataforma/identidad/src/plugin.ts](../plataforma/identidad/src/plugin.ts) (toda ruta declara `config.permiso`; sin él no se registra) y [plataforma/identidad/src/permisos.ts](../plataforma/identidad/src/permisos.ts) (`exigir()` y `filtroDeAlcance()` por empresa, línea y ramal). Los tests autentican con `@crm/identidad/pruebas`, como en [plataforma/identidad/src/plugin.test.ts](../plataforma/identidad/src/plugin.test.ts).

Eventos con outbox (T0-04): [plataforma/eventos/src/publicar.ts](../plataforma/eventos/src/publicar.ts) (`publicar(trx, evento)` dentro de la transacción del caso de uso; las rutas de `reservados` nunca salen en un webhook) y [plataforma/eventos/src/despachador.ts](../plataforma/eventos/src/despachador.ts) (despacho con pg-boss; un `Suscriptor` de otro módulo escribe en la `trx` que recibe y es idempotente por `evento.id`). Test de integración con pg-boss real y receptor HTTP: [plataforma/eventos/src/ciclo.test.ts](../plataforma/eventos/src/ciclo.test.ts).

Escritura auditada (T0-03): [plataforma/auditoria/src/auditar.ts](../plataforma/auditoria/src/auditar.ts) (`auditar(trx, {actor, accion, recurso, antes, despues})` dentro de la transacción del caso de uso, encadenado con la huella del anterior; las consultas de la CNRT, con `auditarConsulta()`) y [plataforma/auditoria/src/verificar.ts](../plataforma/auditoria/src/verificar.ts) (`verificarCadena()`). La base rechaza UPDATE, DELETE y TRUNCATE ([0001-registro.sql](../plataforma/auditoria/db/migraciones/0001-registro.sql)); el test que prueba una alteración saltando los triggers está en [auditoria.test.ts](../plataforma/auditoria/src/auditoria.test.ts).

Auditoría endurecida en la base (T0-36): [0002-endurecer.sql](../plataforma/auditoria/db/migraciones/0002-endurecer.sql) (primer cambio de un esquema con una migración nueva en lugar de editar la aplicada; el trigger exige `registrado_en` monótono y no posterior a la base, recalcula la huella con `sha256()` sobre el mismo JSON canónico que [huella.ts](../plataforma/auditoria/src/huella.ts), incluidos los números como `JSON.stringify` con `auditoria.numero_js()`, y la cabeza solo se mueve con la marca de `encadenar()`). Sus tests, en [auditoria.test.ts](../plataforma/auditoria/src/auditoria.test.ts) (`fecha controlada por la base`, `huella recalculada por la base`).

Informes reproducibles (T0-09): plantilla versionada e inmutable [plataforma/informes/src/plantillas/parte-diario.ts](../plataforma/informes/src/plantillas/parte-diario.ts) (valida los datos JSON y compone un `Documento`, sin `new Date()`, azar ni Intl), PDF determinista con pdf-lib en el proceso [plataforma/informes/src/pdf.ts](../plataforma/informes/src/pdf.ts) (plantilla, versión, corte y huella de datos en los metadatos) y emisión/verificación [plataforma/informes/src/informes.ts](../plataforma/informes/src/informes.ts) (PDF a `@crm/archivos`, fila inalterable en `informes.emitidos`; `verificar` regenera y compara huellas). Un cambio de formato es una versión nueva de la plantilla; la huella fija de cada versión vive en su test ([parte-diario.test.ts](../plataforma/informes/src/plantillas/parte-diario.test.ts)).

Worker y tareas programadas (T0-12): [apps/worker/src/worker.ts](../apps/worker/src/worker.ts) (proceso con configuración por entorno, migración al arrancar y apagado prolijo con tope) y [apps/worker/src/tareas.ts](../apps/worker/src/tareas.ts) (`TareaProgramada`: cron de pg-boss, cada ocurrencia corre una vez aunque haya varios workers, cola `singleton`). Cada módulo suma sus `Suscriptor` y tareas en [apps/worker/src/registro.ts](../apps/worker/src/registro.ts). Test con dos workers sobre la misma base: [apps/worker/src/worker.test.ts](../apps/worker/src/worker.test.ts).

Proceso que no migra en producción (T0-41, [ADR 0011](adr/0011-roles-de-base-separados.md)): [apps/worker/src/esquema.ts](../apps/worker/src/esquema.ts) (`prepararEsquema`: en producción solo comprueba con `migracionesPendientes` y la credencial de la aplicación que el despliegue ya corrió `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION`, y si falta alguna no arranca con `EsquemaDesactualizado`; en desarrollo migra con `DATABASE_URL_MIGRACION` o, sin ella, con `DATABASE_URL` y un aviso). Desde T0-41 el worker de producción ya no migra al arrancar. Tests como `crm_app` contra un monorepo de juguete: [apps/worker/src/esquema.test.ts](../apps/worker/src/esquema.test.ts).

API (T0-11): configuración del entorno validada con zod [apps/api/src/configuracion.ts](../apps/api/src/configuracion.ts) (todas las variables inválidas juntas, sin mostrar valores; DATABASE_URL, OIDC_EMISOR y OIDC_AUDIENCIA obligatorias en producción), app con identidad, OpenAPI y errores RFC 9457 [apps/api/src/app.ts](../apps/api/src/app.ts) (un módulo suma su plugin de rutas en [apps/api/src/registro.ts](../apps/api/src/registro.ts); una ruta sin `config.permiso` impide arrancar; las consultas de la CNRT se auditan con `auditarConsultasEn` de [apps/api/src/auditoria.ts](../apps/api/src/auditoria.ts)), arranque [apps/api/src/arranque.ts](../apps/api/src/arranque.ts) (rutas → migraciones → puerto) y apagado prolijo con tope [apps/api/src/apagado.ts](../apps/api/src/apagado.ts) (su test levanta un servidor real con un request en curso). El contrato sale de los esquemas de cada ruta en `/api/openapi.json` ([apps/api/src/openapi.ts](../apps/api/src/openapi.ts)); las respuestas de error declaran `esquemaDeProblema` de [apps/api/src/problema.ts](../apps/api/src/problema.ts). Logs pino con `traceId` por request, también en el encabezado `x-trace-id` y en cada problem+json ([apps/api/src/log.ts](../apps/api/src/log.ts)).

Arranque sin migrar con la credencial de la aplicación (T0-43, [ADR 0011](adr/0011-roles-de-base-separados.md)): `prepararEsquema` de [apps/api/src/arranque.ts](../apps/api/src/arranque.ts). En producción el proceso solo pregunta `migracionesPendientes(pool, raiz)` con su pool de `crm_app` y, si falta alguna, no arranca con `BaseDesactualizada` (nombra las pendientes y el comando `db:migrar`); en desarrollo migra con `migrarMonorepo(raiz, { entorno, avisar })`, que usa `DATABASE_URL_MIGRACION` o cae a `DATABASE_URL` con un aviso al log. Tests de los dos modos, con y sin pendientes, en [arranque.test.ts](../apps/api/src/arranque.test.ts).

Llamadas salientes a una URL que carga un tercero (T0-17): solo `https`, y la conexión pasa por el `lookup` verificado de [plataforma/eventos/src/despachador.ts](../plataforma/eventos/src/despachador.ts) (`enviarPost`: resuelve en cada envío, rechaza si alguna dirección no es pública según [plataforma/eventos/src/destinos.ts](../plataforma/eventos/src/destinos.ts) y conecta a esa misma dirección, sin redirecciones ni conexiones reutilizadas). El motivo de la falla se guarda sin direcciones. `http` y la red privada son opciones de desarrollo que en producción fallan al pasarlas ([plataforma/eventos/src/desarrollo.ts](../plataforma/eventos/src/desarrollo.ts)).

Ubicación por ramal y km (T0-07): [plataforma/red/src/ubicacion.ts](../plataforma/red/src/ubicacion.ts) (`kmACoordenada`, `coordenadaAKm`, `tramoEntre` y `enTramo` para filtrar por `(ramal, km)` los elementos de un tramo) sobre la calibración pura [plataforma/red/src/calibracion.ts](../plataforma/red/src/calibracion.ts). Un módulo guarda solo `ramal` y `km` (con índice por los dos) y deriva las coordenadas; sus tests migran `red` con `fuenteDeMigracionesRed` y miden contra geodesia de PostGIS, como [plataforma/red/src/ubicacion.test.ts](../plataforma/red/src/ubicacion.test.ts).

Red a una fecha y escritura en la transacción del llamador (T1-01, [ADR 0009](adr/0009-modulo-red-y-consultas-entre-modulos.md) §1): el eje, los puntos fijos y el km de las estaciones son versiones con `vigente_desde` y `vigente_hasta` (la baja, exclusiva) que la base no deja pisar, borrar ni superponer (exclusión con `btree_gist` y triggers en [plataforma/red/db/migraciones/0002-eje-opcional-y-vigencia.sql](../plataforma/red/db/migraciones/0002-eje-opcional-y-vigencia.sql)); toda lectura recibe la fecha `AAAA-MM-DD` explícita y filtra con `vigenteEn` ([fechas.ts](../plataforma/red/src/fechas.ts)). Un ramal sin eje se ubica por km y `kmACoordenada` devuelve `sinEje`. Las funciones de [plataforma/red/src/escritura.ts](../plataforma/red/src/escritura.ts) reciben la `Transaction` del caso de uso (rechazan un `Kysely` suelto), cierran la versión abierta e insertan la nueva, y no auditan ni publican: lo hace el caso de uso del módulo en esa transacción, como en [escritura.test.ts](../plataforma/red/src/escritura.test.ts). La salida en POSGAR 07 va en la faja de cada punto (`fajaPosgar07`, EPSG 5343 a 5349).

Paquete de interfaz compartido (T0-38, [ADR 0010](adr/0010-interfaz-de-los-modulos.md)): [plataforma/ui/src/index.ts](../plataforma/ui/src/index.ts) (lo que importan las pantallas: estilo, componentes, `pedir`, `<ProveedorSesion>`/`<Escritura>`, `useAlcance`) y [plataforma/ui/src/sesion.ts](../plataforma/ui/src/sesion.ts) (conectar la sesión y crear el cliente con el token: solo `apps/web`). Un módulo exporta sus páginas con `definirPaginas` de [plataforma/ui/src/pagina.ts](../plataforma/ui/src/pagina.ts) (ruta relativa al módulo, miga, ancho, permiso y componente diferido que recibe `params`); un paquete con React lleva React, React DOM y TanStack Query como `peerDependencies` y un `tsconfig` con DOM, `jsx` y `declare module "*.css"` ([plataforma/ui/tsconfig.json](../plataforma/ui/tsconfig.json), [src/css.d.ts](../plataforma/ui/src/css.d.ts)). Los tests de componentes llevan `// @vitest-environment jsdom`, como [plataforma/ui/src/sesion/contexto.test.tsx](../plataforma/ui/src/sesion/contexto.test.tsx).

Montaje de las pantallas de los módulos (T0-39, [ADR 0010](adr/0010-interfaz-de-los-modulos.md)): [apps/web/src/modulos.ts](../apps/web/src/modulos.ts) registra los descriptores de cada módulo de `MODULOS_CON_PANTALLAS` (un módulo con `src/web` se suma ahí con su slug del catálogo) bajo `/modulos/<slug>`: tramo de migas, ancho, guarda de escritura con «solo lectura» y componente diferido que recibe `params`. Sin página `/` propia, el módulo muestra su ficha. Su test, con un router en memoria y un descriptor de prueba, es [apps/web/src/modulos.test.tsx](../apps/web/src/modulos.test.tsx). Un módulo montado es una ruta estática sin `$slug`: el módulo en pantalla se lee del camino con `moduloDeCamino` de [apps/web/src/logica/catalogo.ts](../apps/web/src/logica/catalogo.ts). Desde T0-39 `apps/web` ya no tiene copias del design system: lo que los párrafos de T0-10 a T0-37 citan en `apps/web/src/componentes/`, `estilo/tokens.css`, `logica/plazo.ts`, `avisos/`, `alcance/`, `sesion/contexto.tsx` y `pedir` de `api.ts` vive ahora en la misma ruta bajo `plataforma/ui/src/` (`pedir` en `http.ts`) y se importa de `@crm/ui`; en la web quedan el cliente OIDC (`sesion/sesion.ts`, `retorno.ts`), la lectura de los claims (`sesion/usuario.ts`), las guardas de sesión (`sesion/guardas.ts`), el shell y el router.

Cola de escritura sin conexión de la PWA (T1-57, [ADR 0005](adr/0005-frontend-react-impeccable.md)): [plataforma/ui/src/sinConexion/cola.ts](../plataforma/ui/src/sinConexion/cola.ts) guarda en IndexedDB solo los descriptores que declaran `sinConexion: true` (ningún formulario con datos reservados lo hace), sin token ni encabezados, atados al `sub` y la empresa de quien capturó, con una clave que viaja como `Idempotency-Key`; envía en orden, deja visible un rechazo 4xx sin frenar al resto y se detiene ante red caída, 5xx o sesión vencida. Una pantalla escribe con `enviarOEncolar` y muestra lo suyo con `useColaSinConexion`; la web monta `escucharReconexion` y llama a `prepararCierreDeSesion` antes de cerrar la sesión ([escritura.ts](../plataforma/ui/src/sinConexion/escritura.ts)). Los tests de IndexedDB usan una `IDBFactory` nueva de `fake-indexeddb` por test e inspeccionan lo guardado por fuera de la cola ([cola.test.ts](../plataforma/ui/src/sinConexion/cola.test.ts)).

Esqueleto de un módulo (T1-18, el primero): [modulos/sucesos](../modulos/sucesos/) con `SPEC.md` (eventos que publica con nombre, versión, forma y rutas reservadas; [contratos.test.ts](../modulos/sucesos/src/contratos.test.ts) verifica que cada evento de `contratos.ts` tenga un nombre válido y esté documentado), entradas `./contratos`, `./http` (fábrica `crearPluginDeSucesos(dependencias)` que monta `apps/api`), `./worker` (`suscriptores` y `tareas`, con la forma de la tarea escrita en el módulo porque no importa la app), `./web` (`paginas`) y `./migraciones`. Inalterabilidad de un esquema de módulo: [0001-inalterabilidad.sql](../modulos/sucesos/db/migraciones/0001-inalterabilidad.sql) (`sucesos.rechazar_borrado()`, que cada tabla de registros engancha para DELETE y TRUNCATE) con su test contra una base efímera [migraciones.test.ts](../modulos/sucesos/src/db/migraciones.test.ts). Dominio puro migrado de la demo, con el artículo en cada regla y el ErrorDeDominio 422 con todos los campos juntos: [clasificacion.ts](../modulos/sucesos/src/dominio/clasificacion.ts) y [derivacion.ts](../modulos/sucesos/src/dominio/derivacion.ts).

Relojes de un módulo sobre `@crm/plazos` (T1-19, el primero): [modulos/sucesos/src/dominio/relojes.ts](../modulos/sucesos/src/dominio/relojes.ts) arma cada reloj con `crearReloj` (base, plazo, umbral y cumplimiento) y le suma lo del módulo (artículo, carácter, hito y multa de referencia); los días hábiles se cuentan con el calendario administrativo que recibe, nunca a mano, y el estado «cumplido tarde» sale de `aTiempo` de `evaluarReloj`. Exposición de referencia a multas: [penalidades.ts](../modulos/sucesos/src/dominio/penalidades.ts) (UP = 100 × peaje máximo, escenarios de peaje del módulo, US$ al centavo) y [exposicion.ts](../modulos/sucesos/src/dominio/exposicion.ts) (rotulada «Exposición de referencia», `exigible: false`; el peaje cambia los US$, nunca las UP).

Registros con fotos de evidencia y autorización por recurso (T1-46, el primero): [modulos/ambiente/src/aplicacion/puntos.ts](../modulos/ambiente/src/aplicacion/puntos.ts) (alta con la empresa del usuario y `exigir` sobre la línea y el ramal; lectura y edición que cargan el registro y llaman `exigir` antes de tocarlo; edición con `version` y 409, la ubicación nueva también pasa por `exigir`; listado con `filtroDeAlcance` en SQL vía `condicionDeAlcance` de [comun.ts](../modulos/ambiente/src/aplicacion/comun.ts), paginado por id). Las fotos se suben a `@crm/archivos` antes de abrir la transacción y el registro guarda clave, versión, huella y la captura del EXIF o del dispositivo ([dominio/exif.ts](../modulos/ambiente/src/dominio/exif.ts), [dominio/captura.ts](../modulos/ambiente/src/dominio/captura.ts)). La base rechaza el cambio de `empresa_id` y el UPDATE de las fotos ([0002-linea-de-base.sql](../modulos/ambiente/db/migraciones/0002-linea-de-base.sql)). Test de las rutas con PostgreSQL y MinIO reales, varios usuarios y OpenAPI: [http/lineaDeBase.test.ts](../modulos/ambiente/src/http/lineaDeBase.test.ts), con el entorno en [entorno.test-utils.ts](../modulos/ambiente/src/entorno.test-utils.ts).

## Flujo de datos y reglas

- **Toda escritura pasa por la capa `aplicacion/` del módulo**, dentro de una transacción que también escribe la auditoría y el evento en el outbox. La usan la web, la API externa y los agentes por igual.
- **Los módulos no se tocan entre sí**: un módulo importa `plataforma/*` y los `contratos` de otros módulos, nunca su código ni sus tablas. Para reaccionar a otro módulo se suscribe a sus eventos. `herramientas/limites.mjs` lo verifica en CI: imports entre paquetes y, de forma básica, tablas de otro esquema en SQL y Kysely.
- **Leer datos maestros de otro módulo: puerto de consulta** ([ADR 0009](adr/0009-modulo-red-y-consultas-entre-modulos.md)). La interfaz va en el `contratos.ts` del dueño, la implementación en su `src/consultas.ts`, y las apps la inyectan desde su punto de composición (`apps/api/src/composicion.ts`, `apps/worker/src/composicion.ts`). Cada método recibe el ejecutor como `Conexion` (`QueryExecutorProvider`, como en `@crm/red`) y la fecha de vigencia explícita, devuelve objetos planos y nunca escribe ni expone datos reservados. El consumidor se prueba contra una implementación en memoria de la interfaz. Es la única excepción sincrónica a «los módulos no se llaman entre sí» (ADR 0003): toda escritura o comando sigue yendo por eventos.
- **Sin ciclos entre módulos**: las dependencias van de lo maestro (red ferroviaria) a lo transaccional (sucesos, bienes, ambiente, peaje, tráfico). Si el maestro tiene que reaccionar a un evento de un consumidor, se suscribe por el nombre del evento con un esquema propio (lector tolerante), sin importar sus contratos. `contratos.ts` solo tiene tipos, eventos, interfaces de puertos y funciones puras de `dominio/`.
- **Pantallas de los módulos** ([ADR 0010](adr/0010-interfaz-de-los-modulos.md)): viven en `modulos/<m>/src/web` y usan el design system y el cliente de `@crm/ui` (`plataforma/ui`); exportan descriptores de página desde `src/web/index.ts` y `apps/web` las monta en `src/modulos.ts`. Ningún módulo importa `apps/web`.
- **La lógica vive en `dominio/`**, en funciones puras con tests, citando el artículo del pliego del que sale (como en la demo).
- **El kilómetro es la fuente de verdad** de la ubicación: todo se guarda por ramal y km; las coordenadas se derivan.
- **Multiempresa**: cada fila de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`. La autorización por recurso filtra por esos tres en cada consulta (los subcontratistas de ramal y los operadores ven solo lo suyo; contrato 7.2.10.2).
- **Inalterabilidad**: auditoría encadenada con huella del registro anterior; la base rechaza `UPDATE` y `DELETE` sobre la auditoría y sobre documentos firmados.

## Escalado

Vertical, pero sin estado en memoria (ver [ADR 0008](adr/0008-escalado.md)). La API y el worker son procesos separados del mismo código; el worker usa locks de pg-boss para no duplicar tareas. Disparadores para revisar: p95 > 300 ms sostenido, más de 2.000 usuarios concurrentes o posiciones de tren > 50/s.

## Seguridad y datos

- Datos personales (testigos, víctimas, legajos de salud) en columnas reservadas, con consulta auditada (Ley 25.326). El concesionario es responsable; nosotros encargados.
- Secretos solo por variables de entorno; `.env*` nunca entra al repo ni lo leen los agentes.
- Respaldo con recuperación a un punto en el tiempo y réplica en otra zona; exportación completa al final de la concesión (técnico 9.2.6).
- Revisión de seguridad en cada cambio que toca autenticación, permisos, endpoints, SQL o integraciones.

## Observabilidad

Logs estructurados con pino (un `traceId` por request), OpenTelemetry para trazas y métricas, alertas sobre relojes vencidos y salud de integraciones.

Trazas y métricas (T0-14): [plataforma/observabilidad/src/observabilidad.ts](../plataforma/observabilidad/src/observabilidad.ts) (`iniciarObservabilidad` con la configuración de `configuracionDesdeEntorno`: OTLP/HTTP si hay `OTEL_EXPORTER_OTLP_ENDPOINT`, apagada si no, que es como corren los tests; no registra nada global, el proceso pasa su `Observabilidad` a quien la usa; un envío fallido va a `alFallar`, nunca a un request). HTTP: [plataforma/observabilidad/src/http.ts](../plataforma/observabilidad/src/http.ts) (`instrumentacionHttp(obs)`: su `genReqId` va en `Fastify({ genReqId })` y hace que el id del request sea el traceId de la traza, el mismo del log; `registrar(app)` sobre la instancia raíz mide `http.server.request.duration` por método y patrón de ruta, nunca la URL). El p95 por ruta en el proceso sale de `latenciasPorRuta` ([percentiles.ts](../plataforma/observabilidad/src/percentiles.ts)). Worker: `trazarTarea(obs, nombre, fn)` ([tareas.ts](../plataforma/observabilidad/src/tareas.ts)); relojes vencidos por módulo: `observarRelojesVencidos` ([relojes.ts](../plataforma/observabilidad/src/relojes.ts)). Los tests usan `observabilidadDePrueba()` de `@crm/observabilidad/pruebas`, como [http.test.ts](../plataforma/observabilidad/src/http.test.ts); el envío OTLP real se prueba contra un receptor HTTP local en [otlp.test.ts](../plataforma/observabilidad/src/otlp.test.ts).

## Estrategia de tests

| Nivel        | Herramienta                       | Qué cubre                                                            | Dónde corre                            |
| ------------ | --------------------------------- | -------------------------------------------------------------------- | -------------------------------------- |
| Unit         | Vitest                            | Dominio puro (reglas del pliego, plazos, cálculos)                   | Compuerta y CI                         |
| Integración  | Vitest + PostgreSQL real (Docker) | Casos de uso de `aplicacion/` contra la base, con auditoría y outbox | Compuerta y CI                         |
| Contrato     | Vitest + OpenAPI                  | Rutas HTTP con `fastify.inject`                                      | Compuerta y CI                         |
| E2E          | Playwright                        | Journeys de cada módulo, a 375 y 1280 px                             | Compuerta (si se tocan pantallas) y CI |
| Trazabilidad | `herramientas/trazabilidad.mjs`   | Todo requisito "hecho" tiene un test que lo nombra                   | CI                                     |

## Preguntas abiertas

- País de alojamiento (Argentina o país adecuado para la Ley 25.326).
- Manual del STC y si Belgrano Cargas cede la licencia: hasta tenerlo, adaptador con interfaz propia y simulador.
- Disponibilidad exigida al sistema de tráfico (técnico 9.2.2).
- Texto de la Res. MEC 1984/2026 (neutralidad del acceso abierto).
- Validación legal de la frontera con el ERP (técnico 9.3.1).
