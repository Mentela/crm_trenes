---
id: T1-54
titulo: Ambiente: pedidos de información de la AC con su reloj y exportación ambiental con huellas
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46, T1-56]
requisitos: [REQ-AMB-017, REQ-AMB-021]
requiere_humano: false
---

## Objetivo

Registrar los pedidos de información de la AC con su reloj y armar la respuesta con documentos del repositorio del módulo; exportar todos los antecedentes ambientales en formato abierto con la exportación de `plataforma/db` (T1-56). El envío de la respuesta con constancia es T1-79.

## Criterio de aceptación

- Cada pedido tiene fecha, requirente y plazo y abre un reloj; la respuesta se arma con documentos del módulo, cada uno con su huella, que quedan vinculados al pedido.
- La exportación incluye línea de base con fotos, SGAS, licencias, inspecciones, incidentes, pasivos y reportes, con sus huellas verificables (test que altera un archivo y falla la verificación).
- Deja REQ-AMB-017 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-79.
- Pasa REQ-AMB-021 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.6.8, 24.1.5 y 24.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
