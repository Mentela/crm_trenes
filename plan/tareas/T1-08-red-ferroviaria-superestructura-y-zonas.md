---
id: T1-08
titulo: Red ferroviaria: superestructura de los activos lineales y zonas de vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-07]
requisitos: [REQ-RED-011, REQ-RED-021]
requiere_humano: false
---

## Objetivo

Importar los activos lineales de cada línea como capa de superestructura (línea de base) y registrar las zonas de vía que exige el registro de inspecciones, con la división de cada línea como zona por defecto.

## Criterio de aceptación

- La importación conserva todos los campos de los activos lineales; «No Informa» o celda vacía queda «sin dato» con el texto original, y sale el listado por línea de segmentos operativos con superestructura sin dato.
- Cada km de la red operativa pertenece a exactamente una zona vigente; cambiar los límites deja la versión anterior con su fecha; un km operativo sin zona impide cerrar la carga y sale listado.
- El puerto `ConsultasDeRed` crece con la zona.
- Pasa REQ-RED-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 24; San Martín anexo 1, p. 26; Urquiza anexo 1, p. 24–25
- Anexo IV 5.3.1 («Registro por zona»)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-08, modo autónomo):
  1. Migración `0008-superestructura-y-zonas.sql`: `filas_de_activos_lineales` (como las del anexo III), columna `fila_de_activos_lineales_id` en `segmentos_de_capa`, `importaciones.listado` suma `activos-lineales`; `zonas`, `limites_de_zona` (exclusión por ramal, km y vigencia: un km en a lo sumo una zona a la vez) y `cierres_de_zonas`. Sin borrado ni pisado.
  2. Dominio `activosLineales.ts` (lectura de la planilla por línea, «No Informa» y celda vacía → «sin dato» con su texto, listado de superestructura sin dato en los tramos operativos) y `zonas.ts` (validación, superposición, zona de un km, km operativos sin zona).
  3. Aplicación: `importarActivosLineales` (capa `superestructura`, informe de carga de T1-05, idempotente), `superestructuraSinDato`, `registrarZona`, `cambiarLimitesDeZona` (baja de la versión anterior con su fecha), `zonasALaFecha`, `versionesDeZona`, `huecosDeZonasALaFecha` y `cerrarCargaDeZonas` (rechaza con el listado si hay km operativos sin zona).
  4. Puerto: `tramo` devuelve además `zona` (campo opcional, como los de T1-06 y T1-07).
  5. Tests primero (dominio y contra la base), SPEC.md y eventos nuevos.
- Hecho (T1-08): migración `0008-superestructura-y-zonas.sql`; dominio `activosLineales.ts` y `zonas.ts`; casos de uso `importarActivosLineales`, `superestructuraSinDato`, `registrarZona`, `cambiarLimitesDeZona`, `cerrarCargaDeZonas` y lecturas `zonasALaFecha`, `versionesDeZona`, `kmSinZonaALaFecha` (el `huecosDeZonasALaFecha` del plan) y `tramosOperativosALaFecha`; el puerto `tramo` devuelve `zona`; eventos `activos-lineales-importados`, `zona-registrada`, `limites-de-zona-cambiados` y `carga-de-zonas-cerrada` documentados en SPEC.md; fixtures `fixtures/activos-lineales/` (extractos con filas «cotejar»). REQ-RED-011 y REQ-RED-021 pasan a hecho.
- Decisiones: el valor de la capa `superestructura` admite `{ sinDato: true, texto }` por campo (amplía `ValoresDeCapa`, sin consumidores fuera del módulo); `OrigenDelSegmento.tipo` suma `activos-lineales` (los eventos siguen en versión 1: ningún suscriptor lo valida todavía). «Red operativa»: tramos vigentes que no están sin operación, sin circulación ni clausurados; un tramo sin situación registrada cuenta como operativo («Interpretación: validar con el asesor»). La zona por defecto es la división, registrada con `registrarZona` (no se deriva sola de la columna «División» de los activos lineales; queda para la carga operativa). Las columnas «Línea» y «Vía» de Belgrano se resuelven al transcribir en `ramal` y `via`; el texto original de cada fila queda guardado.
- Verificación: `pnpm verificar` en verde (221 archivos de test, 2105 tests). Sin pantallas: no corresponde e2e. La revisión se hizo en este mismo contexto con los criterios de `revisor-codigo` y `revisor-seguridad`: esta sesión no tiene herramienta para lanzar subagentes.
