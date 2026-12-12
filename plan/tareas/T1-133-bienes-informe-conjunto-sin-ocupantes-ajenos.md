---
id: T1-133
titulo: Bienes: el informe conjunto solo lee ocupantes de sus bienes y fija línea y clase al cierre
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-76]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar los dos hallazgos medios de datos personales y de «única oportunidad» que dejó abiertos la revisión de la PR #146 (T1-76), más dos huecos de autorización y de tests. El cierre del informe conjunto y su documento leen y auditan identidades de ocupantes que no son del informe. Son datos personales, así que la integra una persona.

## Criterio de aceptación

Cada test nuevo de esta lista tiene que fallar con el código de T1-76 (se corre antes de cambiar el código y se deja constancia en Notas).

1. **Ocupantes ajenos (Ley 25.326, art. 4: datos adecuados y no excesivos; contrato 6.1.2 iii).** Hoy `cerrarInformeConjunto` y `documentoDelInformeConjunto` (`src/aplicacion/informesConjuntos.ts`) llaman a `identidadesDeOcupantes` (`src/aplicacion/ocupaciones.ts`) solo con `{ linea, motivo }`, y esa función lee y audita toda ocupación de la línea que entre en el alcance del usuario. Se cambia para que la consulta filtre en SQL por la empresa del informe (`o.empresa_id`) y por los bienes del informe (`o.bien_id in (…)`): en el cierre, los ids que arma `armarContenido`; en el documento, los `bienId` guardados en `contenido.bienes`. La auditoría (`auditarLectura`) solo registra esas lecturas. Tests en `src/http/informesConjuntos.test.ts`:
   - Un usuario con `datos_reservados` y alcance sobre dos empresas (usuario de prueba nuevo en `src/entorno.test-utils.ts`, p. ej. `reservadoDosEmpresas`, empresas `concesionaria` y `otra-concesionaria`) cierra el informe de Belgrano de su empresa. Una ocupación de `otra-concesionaria` en Belgrano no sale en el informe y `lecturas(ocupacionAjena)` queda vacío.
   - Una ocupación sobre un inmueble de Belgrano de la misma empresa que no está en el informe (clase distinta de `transferido`, p. ej. `incorporado`) no sale en el informe ni en el documento, y `lecturas(ocupacionFueraDelInforme)` queda vacío después del cierre y después de `POST /bienes/informes-conjuntos/:id/documento`.
2. **«Única oportunidad» (contrato 6.3.5).** Hoy `exigirObservable` (`src/aplicacion/observaciones.ts`) mira la línea y la clase actuales del bien (`candadoDelInforme(trx, bien.empresaId, bien.linea)` y `exigirBienTransferido(bien.clase, …)`), así que un bien que cambió de línea o de clase después del cierre se puede volver a observar. El cierre fija y guarda la línea y la clase de cada bien del informe (tabla `bienes.bienes_de_informe_conjunto` con `informe_id`, `bien_id`, `empresa_id`, `linea` y `clase`, o columnas equivalentes; migración nueva). `registrarObservacion` y `agregarFotos` rechazan con 422 `informe-inicial-cerrado` todo bien que figure en un informe cerrado, cualquiera sea su línea o su clase de hoy. Dos tests en `src/http/observaciones.test.ts` (describe «una sola oportunidad (contrato 6.3.5)»): cerrado el informe, se cambia la línea del bien a una línea con el informe abierto y se espera el rechazo de una observación nueva; ídem cambiando la clase a una que no sea `transferido` y volviendo a `transferido`.
3. **`agregarFotos` por un usuario de otra empresa.** `agregarFotos` no llama a `exigirEmpresaDelUsuario` (sí lo hace `registrarObservacion`): un usuario de otra empresa con alcance de escritura sobre los bienes de la concesionaria (usuario de prueba nuevo, p. ej. un contratista de `contratista-sa` con rol `subcontratista` o `concesionario` y `empresas: ["concesionaria"]`) puede sumar fotos. Se llama a `exigirEmpresaDelUsuario(usuario, bien)` después de `observacionAutorizada`. Test en `src/http/observaciones.test.ts`: `POST /bienes/observaciones/:id/fotos` de ese usuario da 404 (convención del módulo: `exigirEmpresaDelUsuario` responde 404 como fuera del alcance) y la observación no cambia. El `otraEmpresa` de hoy ya recibe 404 por el alcance, así que no sirve para este test.
4. **Test de REQ-BIE-003 que no prueba su título.** En `src/http/informesConjuntos.test.ts`, «REQ-BIE-003: el cierre toma la empresa del usuario y rechaza una línea fuera de su alcance» solo prueba el rechazo de la línea fuera del alcance: la parte de «toma la empresa del usuario» se limita a contar filas, sin que nadie de otra empresa intente cerrar. Se corrige el test, no el título: un usuario de otra empresa con `datos_reservados` (usuario de prueba nuevo) da de alta y releva un bien transferido de su empresa en Belgrano y cierra el informe de Belgrano: el informe que resulta es de su empresa (`empresaId`), con solo ese bien, sin bienes, ocupaciones ni lecturas auditadas de la concesionaria. Sin bienes propios en la línea, el mismo pedido da 422 `informe-sin-bienes` (`validarCierreDelInforme`) y no toca el informe de la concesionaria. Se revisan los demás títulos `REQ-BIE-003` del archivo con el mismo criterio.

Fuera de esta tarea: la huella de las fotos calculada por el servidor va en T1-135 (`modulos/bienes`) y el almacén para bienes en T1-136 (`apps/api`). Ver `plan/decisiones.md`.

## Fuentes

- Revisión de la PR #146 (T1-76), 2026-11-30: hallazgos medios (1) identidades de ocupantes no incluidos leídas y auditadas en el cierre y el documento, y (2) «única oportunidad» con la línea y la clase actuales.
- Revisión de la PR #153 (T1-128), 2026-11-30.
- REQ-BIE-003, REQ-BIE-005; contrato 6.1.2 iii, 6.3.5 y 7.2.10.2; Ley 25.326, art. 4.

## Notas

- Creada por T1-128 (2026-11-30). Se toma después de que se integre T1-76.
- La PR #146 (T1-76) se integra con dos hallazgos medios de datos personales abiertos (los puntos 1 y 2 de su revisión: ocupantes no incluidos leídos y auditados; «única oportunidad» con línea y clase actuales). Los corrige esta tarea; constancia en `plan/decisiones.md` (Pendientes de revisar).
- Nombres tomados de la rama `tarea/T1-76` (PR #146 sin integrar al 2026-11-30): `cerrarInformeConjunto`, `documentoDelInformeConjunto`, `armarContenido`, `identidadesDeOcupantes`, `auditarLectura`, `exigirObservable`, `candadoDelInforme`, `agregarFotos`, `observacionAutorizada`, `exigirEmpresaDelUsuario` (`src/aplicacion/comun.ts`). Si cambian al integrarse, se usan los de `desarrollo`.

### Plan (2026-12-01)

1. Tests de los cuatro criterios en `src/http/informesConjuntos.test.ts` y `src/http/observaciones.test.ts`, con usuarios de prueba nuevos (`reservadoDosEmpresas`, `reservadoOtraEmpresa`, `contratista`), corridos contra el código de T1-76 para ver que fallan.
2. `identidadesDeOcupantes` filtra en SQL por empresa, línea, bienes y (si vienen) ocupaciones del informe; el cierre y el documento le pasan lo del informe.
3. Migración `0007-bienes-de-informe-conjunto.sql` (tabla `bienes.bienes_de_informe_conjunto`, inmutable, con la línea y la clase al cierre y relleno desde los informes ya cerrados); el cierre la escribe y `exigirObservable` la consulta.
4. `agregarFotos` llama a `exigirEmpresaDelUsuario`.

### Hecho (2026-12-01)

- Constancia de que los tests nuevos fallan con el código de T1-76 (corrida antes de cambiar el código): fallaron los 6. «el cierre toma la empresa del usuario…» (lecturas de la concesionaria por el usuario de otra empresa), «el cierre lee y audita solo los ocupantes de los bienes del informe…» y «el documento… vuelve a leer solo…» (lecturas de `ocupacionAjena` y `ocupacionFueraDelInforme`), «pasa a una línea con el informe abierto» (201 en vez de 422), «cambia de clase y vuelve a transferido» (`bien-no-transferido` en vez de `informe-inicial-cerrado`) y «otra empresa… no suma fotos» (200 en vez de 404).
- 1: `PedidoDeIdentidades` pasa a `{ empresa, linea, bienIds, ocupacionIds?, motivo }`; `delInforme` en `informesConjuntos.ts` lo arma desde `armarContenido` (cierre) o desde `contenido.bienes` (documento), con los ids de las ocupaciones que lleva el informe: una ocupación cargada después del cierre tampoco se lee en el documento. El cierre arma el contenido antes de leer identidades (sigue respondiendo 403 sin el rol antes que 422).
- 2: `bienes.bienes_de_informe_conjunto` (`informe_id`, `bien_id`, `empresa_id`, `linea`, `clase`; claves foráneas compuestas con la empresa al informe y al bien; `unique (id, empresa_id)` nuevo en `informes_conjuntos` para eso). `exigirObservable` rechaza con 422 `informe-inicial-cerrado` todo bien que figure ahí, antes de mirar la clase y la línea de hoy.
- 3: `agregarFotos` exige la empresa del usuario después de `observacionAutorizada`.
- 4: el test corregido cierra por el caso de uso (`cerrarInformeConjunto`) con `reservadoOtraEmpresa`, porque por la API su token se rechaza (403, T1-86/T1-103: los roles reservados son solo de la concesionaria; también se comprueba). El usuario tiene alcance también sobre la concesionaria, para que el test pruebe que se toma la empresa del usuario y no el alcance. Revisados los demás títulos `REQ-BIE-003`: «un usuario de otra empresa… recibe 404 al leer el informe o su documento» no probaba el documento para otra empresa; se suma (403 por la ruta sin rol; 404 por el caso de uso con el rol, sin lecturas auditadas).
- `src/http/ocupantes.test.ts`: solo se adaptan los argumentos de `identidadesDeOcupantes` a la firma nueva (empresa, línea y los bienes creados); las aserciones no cambian. `src/db/migraciones.test.ts`: la tabla nueva en la lista de columnas `empresa_id`/`linea` y un test de sus claves foráneas e inmutabilidad.
- Queda abierto (no lo pide la tarea): ~~si un bien cambia de línea después del cierre, sus ocupaciones pasan a otra línea y el documento del informe viejo ya no las lee~~. Corregido por T1-199: la línea y el ramal de una ocupación se fijan al crearla y no siguen al bien, así que el caso es el del bien que cambió de línea **antes** del cierre: entra al informe de su línea nueva y sus ocupaciones siguen con la línea vieja; el filtro `o.linea` y el alcance sobre la ocupación las dejaban afuera (`identidad: null` en el cierre y en el documento). T1-199 lo resuelve: `identidadesDeOcupantes` se autoriza por el informe y lee los bienes del informe (los de `bienes_de_informe_conjunto` en el documento de un informe cerrado), sin filtrar por la línea ni el alcance de la ocupación.
- Revisión: no hay herramienta de subagentes en esta sesión; la revisión de código y seguridad se hizo en el mismo contexto siguiendo los roles `revisor-codigo` y `revisor-seguridad`. Sin hallazgos críticos ni altos.
