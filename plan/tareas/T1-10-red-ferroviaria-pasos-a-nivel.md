---
id: T1-10
titulo: Red ferroviaria: inventario de pasos a nivel con protección y zona versionadas
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-05]
requisitos: [REQ-RED-013, REQ-RED-020]
requiere_humano: false
---

## Objetivo

Importar los listados de cruces de las tres líneas como inventario de pasos a nivel (PaN), con la protección y la zona urbana versionadas para que mantenimiento sepa qué régimen de multa aplica cada día.

## Criterio de aceptación

- Cada PaN tiene ramal, km, denominación, provincia, tipo, protección, zona urbana sí o no y presencia de P.1 y P.3; lo que el anexo no trae queda «sin dato» y sale en un listado para relevar.
- El listado de PaN de un tramo devuelve los que caen entre dos km; la protección y la zona se versionan con fecha.
- Un PaN cuya provincia en el anexo no coincide con la jurisdicción del tramo (T1-04) sale en el informe de carga.
- El puerto `ConsultasDeRed` crece con los PaN a menos de una distancia dada (los usa sucesos para la recurrencia).
- Pasa REQ-RED-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-020 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 25 y ss.; San Martín anexo 1, p. 35–77; Urquiza anexo 1, p. 40–53
- Técnico 27.10.1 y 27.10.4; anexo IV 5.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).

### Plan (T1-10)

1. Dominio `src/dominio/pasosANivel.ts` (puro, con tests): planilla `pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3`; lectura de cada celda a su valor o «sin dato» con el texto original (`CampoSinDato`); rechazos (sin ramal, km inválido, PaN repetido en el archivo); comparación de la provincia del anexo con la jurisdicción del km (`provincia-distinta`, observada); PaN entre dos km; campos sin dato; validación del cambio de protección, zona urbana y señales P.1 y P.3.
2. Migración `0010-pasos-a-nivel.sql`: `pasos_a_nivel` (lo fijo del anexo, una fila por línea, página y fila) y `atributos_de_pasos_a_nivel` (protección, zona urbana, P.1 y P.3 versionados con su cambio; exclusión por PaN y vigencia), inalterables, sin DELETE para `crm_app`; test de la base.
3. Aplicación `src/aplicacion/pasosANivel.ts`: `importarPasosANivel` (candado por línea, informe de carga de T1-05, idempotente, un cambio por importación como fundamento, audita y publica `red-ferroviaria.pasos-a-nivel-importados`), `cambiarAtributosDePasoANivel` (patrón de vigencia REQ-RED-033, candado por PaN, publica `red-ferroviaria.atributos-de-paso-a-nivel-cambiados`), `pasosANivelALaFecha` (por línea, ramal y entre dos km), `versionesDelPasoANivel`, `pasosANivelSinDato` (el listado para relevar) y `pasosANivelCercanos`.
4. Puerto: `ConsultasDeRed.pasosANivelCercanos?` (opcional en la interfaz, siempre en `crearConsultasDeRed()`), con test en `consultas.test.ts`.
5. Fixtures `fixtures/pasos-a-nivel/` (extractos de las tres líneas, con «cotejar»), SPEC.md y arquitectura.

### Hecho (T1-10)

- Dominio `modulos/red-ferroviaria/src/dominio/pasosANivel.ts`: planilla común a las tres líneas, cada celda a su valor o «sin dato» con su texto; lo sin dato no se observa (sale en `pasosANivelSinDato`), un valor impreso que no se reconoce sí (`valor-no-reconocido`); motivo nuevo `provincia-distinta` en el informe de carga (REQ-RED-020).
- Migración `0010-pasos-a-nivel.sql`: `pasos_a_nivel` (lo fijo) y `atributos_de_pasos_a_nivel` (protección, zona urbana, P.1 y P.3 versionados, exclusión por PaN y vigencia), inalterables.
- Casos de uso en `aplicacion/pasosANivel.ts`: `importarPasosANivel`, `cambiarAtributosDePasoANivel`, `pasosANivelALaFecha` (entre dos km), `versionesDelPasoANivel`, `pasosANivelSinDato`, `pasosANivelCercanos`; eventos `pasos-a-nivel-importados` y `atributos-de-paso-a-nivel-cambiados`.
- Puerto: `ConsultasDeRed.pasosANivelCercanos?` (opcional en la interfaz, siempre en `crearConsultasDeRed()`).
- Decisiones: P.1 y P.3 se versionan junto con la protección y la zona (se relevan después de la carga); el tipo del pliego se guarda en dos campos, `tipo` (vehicular/peatonal) y `caracter` (público/particular); un PaN se identifica por ramal, km y denominación; no se controla que el PaN caiga en un tramo concesionado (como los desvíos).
- Fixtures en `fixtures/pasos-a-nivel/`: las filas son de ejemplo («cotejar»); el de Belgrano no tiene fuente transcripta (las p. 25 y ss. quedaron fuera de la extracción de `docs/fuentes`), hay que transcribir el PDF.
- Verificación: `pnpm verificar` en verde (245 archivos, 2293 tests). Sin pantallas: no aplica e2e.
- Revisión: en esta sesión no hay herramienta para lanzar subagentes; la revisión con los criterios de `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff (SQL parametrizado, sin DELETE para `crm_app`, concurrencia con candado por PaN y exclusión en la base), sin hallazgos graves.
- REQ-RED-013 pasa a hecho; REQ-RED-020 sigue en curso (sus tests nuevos lo nombran; lo cierra T1-12).
