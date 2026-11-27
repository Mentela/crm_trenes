---
id: T1-04
titulo: Red ferroviaria: límites de la concesión, jurisdicción por km y puerto ConsultasDeRed con tramo, alcance y jurisdicción
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-03]
requisitos: [REQ-RED-001, REQ-RED-007, REQ-RED-020, REQ-RED-035]
requiere_humano: false
---

## Objetivo

Registrar los límites de la concesión y la provincia (y municipio, si está) de cada km, y publicar el puerto de consulta que usan sucesos y bienes (ADR 0009 §2). El puerto nace con lo mínimo y crece en las tareas que agregan cada dato.

## Criterio de aceptación

- Cada límite es un punto ramal + km con tipo (fin de concesión, empalme con otra red, frontera) y fuente; ningún tramo concesionado cruza un límite (se rechaza).
- Cada km de la red concesionada cae en exactamente una provincia; un hueco o una superposición de jurisdicciones se rechaza o se lista.
- `src/contratos.ts` exporta la interfaz `ConsultasDeRed` y sus tipos, solo tipos: cada método es `async`, recibe primero la `Conexion` del consumidor y después un objeto con la fecha de vigencia explícita, y devuelve objetos planos de solo lectura. Nace con `tramo` (ramal, km, fecha → tramo y si está dentro de la concesión) y `jurisdiccion`.
- `src/consultas.ts` implementa la interfaz con `crearConsultasDeRed()`; `contratos.ts` nunca la reexporta. La implementación se prueba contra la base, y un test verifica que una ubicación fuera de la concesión llega marcada al consumidor.
- La firma sigue el ADR 0009 §2 al pie de la letra (crece agregando métodos o campos opcionales) y queda documentada en `SPEC.md`.
- Pasa REQ-RED-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-02), con al menos un test que lo nombra en el título.
- Deja REQ-RED-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.
- Deja REQ-RED-020 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.
- Deja REQ-RED-035 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Urquiza anexo 1 (Garupá km 582,400); PBCP Belgrano anexo 1, mapa
- Circular 5, C62

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-04, agente autónomo): 1) dominio puro de límites (`dominio/limites.ts`: tipos, validación, `cruzaElLimite`) y de jurisdicción (`dominio/jurisdiccion.ts`: catálogo ISO 3166-2:AR, validación, superposición, `jurisdiccionEn`, `huecosDeJurisdiccion`), con tests; 2) migración `0004-limites-y-jurisdicciones.sql` (tablas inalterables, exclusiones y trigger `tramo_cruza_limite` con candado por ramal), con test en `db/limites.test.ts`; 3) casos de uso `registrarLimite` y `registrarJurisdiccion` (auditan y publican `limite-registrado` y `jurisdiccion-registrada`), lecturas a una fecha y la regla del cruce en `registrarTramo` y `cambiarProgresivas`; 4) puerto `ConsultasDeRed` (interfaz en `contratos.ts`, implementación en `consultas.ts`) probado contra la base; 5) SPEC.md, requisitos y `docs/arquitectura.md`.
- Hecho: límites como punto ramal + km con tipo (`fin-de-concesion`, `empalme`, `frontera`), fuente obligatoria y vigencia; ningún tramo concesionado los cruza (dominio + trigger de la base con `pg_advisory_xact_lock` por ramal, probado con dos altas en paralelo; terminar en el límite vale). Jurisdicción por segmentos con provincia ISO 3166-2:AR, departamento y municipio opcionales: la superposición se rechaza (dominio + exclusión) y los huecos se listan con `huecosDeJurisdiccion` (no se pueden rechazar porque la carga es por partes). El km que comparten dos segmentos contiguos cae en el que empieza ahí.
- Puerto: `ConsultasDeRed.tramo(conexion, { ramal, km, fecha })` y `.jurisdiccion(conexion, { ramal, km, fecha })`, `async`, con la `Conexion` (`QueryExecutorProvider`) del consumidor primero y la fecha explícita; devuelven objetos congelados (`SoloLectura<…>`). `crearConsultasDeRed()` se exporta como `@crm/red-ferroviaria/consultas` (nuevo export en el package.json del módulo) para que las apps la inyecten; `contratos.ts` no la reexporta (lo controla un test).
- Requisitos: REQ-RED-001 pasa a `hecho`; REQ-RED-007, REQ-RED-020 y REQ-RED-035 quedan `en-curso` con tests que los nombran.
- Para otras tareas (fuera del módulo): montar `crearConsultasDeRed()` en `apps/api/src/composicion.ts` y `apps/worker/src/composicion.ts` es T1-86 (y la de worker, la tarea que monte el primer consumidor). La carga real de los límites (Garupá km 582,400, Socompa, Salto Grande, Paso de los Libres) y de la jurisdicción desde los anexos queda para la importación de listados; acá solo están los casos de uso y los tests usan esos puntos como ejemplo.
- Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 160 archivos de test). Sin pantallas: no aplica e2e.
- Revisión: no había herramienta de subagentes en la sesión; la revisión de `revision/SKILL.md` la hizo el mismo agente con el rol de `revisor-codigo` y `revisor-seguridad` sobre el diff (ver la PR).
