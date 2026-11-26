---
id: T0-08
titulo: Archivos: S3 con bloqueo de objetos y huellas
etapa: 0
modulo: plataforma/archivos
estado: lista
depende: [T0-01]
requisitos: [REQ-PLA-008]
requiere_humano: false
---

## Objetivo

Paquete `@crm/archivos`: subir, leer y firmar URLs sobre un bucket S3 con object lock (MinIO en `docker compose`), con huella SHA-256, tipo y tamaño validados. Los metadatos los guarda cada módulo.

## Criterio de aceptación

- REQ-PLA-008: un archivo subido devuelve su huella y queda en modo compliance
- REQ-PLA-008: sobrescribir o borrar una versión bloqueada falla
- Rechaza tipos no permitidos y tamaños sobre el límite

## Fuentes

- docs/adr/0002
- Técnico 17.2.2

## Notas

- (sin notas)
