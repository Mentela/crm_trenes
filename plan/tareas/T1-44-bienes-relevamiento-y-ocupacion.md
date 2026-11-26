---
id: T1-44
titulo: Bienes: relevamiento de existencia y estado con reloj de 120 días y ocupación de los inmuebles
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-42]
requisitos: [REQ-BIE-003, REQ-BIE-004]
requiere_humano: false
---

## Objetivo

Registrar el relevamiento de cada bien transferido y la ocupación de los inmuebles, con el reloj del informe conjunto. El cierre del informe conjunto con efecto ante el Concedente es T1-76.

## Criterio de aceptación

- Cada bien transferido tiene existencia (verificada, faltante o no relevada), estado físico y jurídico, contratos y gravámenes, fecha y responsable del relevamiento.
- Un reloj vence a los 120 días de la firma del contrato y avisa 30 días antes (tarea programada en `src/worker.ts`).
- Cada inmueble queda libre u ocupado; una ocupación no se guarda sin zona (polígono o tramo de ramal y km) y carácter; la identidad del ocupante es opcional y reservada. Se pueden cargar, pero **ninguna ruta de esta tarea los devuelve** a ningún rol (tampoco al concesionario): viven en tablas propias marcadas `reservado` en la migración (T1-56 las deja fuera de las exportaciones) y las rutas de consulta y los listados no las leen. Test: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta. Su lectura auditada es T1-88. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256.
- Rutas con `config.permiso` y OpenAPI. Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el relevamiento o la ocupación (a través de su bien) y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el relevamiento o la ocupación (a través de su bien).
- Deja REQ-BIE-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-76.
- Deja REQ-BIE-004 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-88 (la lectura por roles autorizados).

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 5.2.1 inc. 1, 6.1.1 a 6.1.6; PBCG 3.2.2.2
- PBCP anexo 2 de cada línea (usurpaciones)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la identidad del ocupante no sale por ninguna ruta automática; su lectura queda en T1-88.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la auditoría no copia el valor y REQ-BIE-004 lo cierra T1-88.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).
