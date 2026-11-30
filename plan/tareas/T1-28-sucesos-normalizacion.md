---
id: T1-28
titulo: Sucesos: inicio de trabajos y normalización con precaución de velocidad
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-22]
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-033]
requiere_humano: false
---

## Objetivo

Registrar el inicio de los trabajos de restitución y la normalización del tramo, que cumplen sus relojes, con la duración de la interrupción y el control de la precaución de velocidad.

## Criterio de aceptación

- Registrar la hora de inicio de los trabajos cumple el reloj de restitución (o lo deja «cumplido tarde»); normalizar cumple el reloj objetivo de restablecimiento y guarda la hora real y la duración de la interrupción por ramal.
- Un suceso con daños en la vía no se normaliza sin el número del boletín de precaución (dato; los boletines son de BOL en la etapa 2) o la constancia fundada de que no hace falta.
- Publica `sucesos.suceso_normalizado`; rutas con `config.permiso` y OpenAPI.
- Toda ruta que cuelga de un suceso (por su id o por el id de su normalización) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al registrar el inicio de los trabajos o normalizar ese suceso, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-004 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-033 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- Técnico 8.3.1 y 24.3.3; contrato 7.6.4.1 y 7.6.4.5; anexo IV 5.2

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Hecha por T1-28 (agente autónomo). Plan seguido: reglas puras en `modulos/sucesos/src/dominio/normalizacion.ts` (con test), migración `0010-normalizacion.sql`, casos de uso en `src/aplicacion/normalizacion.ts`, rutas y esquemas en `src/http/normalizacion.ts` y `esquemasDeNormalizacion.ts`, tests de integración en `src/http/normalizacion.test.ts`.
- Rutas: `POST /sucesos/:id/inicio-de-trabajos` (permiso `escribir sucesos.suceso`), `POST|GET /sucesos/:id/normalizacion`, `GET /sucesos/normalizaciones`, `GET /sucesos/normalizaciones/:id` y `GET /sucesos/interrupciones-por-ramal` (permiso `sucesos.normalizacion`). Todas cargan y autorizan el suceso en el caso de uso (404 a otra empresa u otro ramal); los listados filtran con `condicionDe` (`filtroDeAlcance`) en SQL.
- `normalizaciones_del_suceso` (una por suceso, inalterable): hora real, interrupción desde la hora del suceso hasta la normalización con su duración en minutos (columna generada), daños en la vía y la precaución (boletín o constancia fundada; la base exige una de las dos si hubo daños y nunca las dos). El suceso pasa a «normalizado» y se cumplen los relojes `restitucion` y `restablecimiento` en `relojes_del_suceso` (a tiempo o «cumplido tarde»). Publica `sucesos.suceso-normalizado` (con `boletinDePrecaucion`, campo agregado al contrato) y `sucesos.suceso-actualizado`.
- Decisiones de dominio (sin ADR, son reglas del pliego; «validar con el asesor»): (1) daños en la vía = dato 8 con metros > 0; (2) solo se normaliza un suceso «informado», para que el dato 8 esté cargado o con «no aplica» fundado antes de decidir la precaución; (3) el accidente que interrumpe necesita registrado el inicio de los trabajos antes de normalizar (409); (4) el inicio de los trabajos se registra una vez, solo si el suceso interrumpe, nunca antes del conocimiento ni a futuro; (5) la interrupción empieza a la hora del suceso.
- Fuera de alcance: una edición posterior del suceso (por ejemplo, cambiar los daños en la vía) no revisa la precaución ya resuelta; corregir un inicio o una normalización mal cargados no tiene ruta (habría que decidir cómo se corrige un registro inalterable). La fuente de la demo (`C:/Users/loren/Proyectos/demo_trenes/...`) no está accesible desde el entorno del agente.
- Verificación: `pnpm verificar` en verde (ver la PR); revisión hecha por el mismo agente leyendo los roles de `revisor-codigo` y `revisor-seguridad` (sin herramienta de subagentes en la sesión): se corrigió una consulta por fila (N+1) del reloj de restablecimiento en los listados.
