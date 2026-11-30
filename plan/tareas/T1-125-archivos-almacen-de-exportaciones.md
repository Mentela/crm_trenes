---
id: T1-125
titulo: Archivos: subida en streaming de un archivo empaquetado, cifrada y sin bloqueo, con vencimiento
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Segunda consecuencia del ADR 0015: que `@crm/archivos` pueda guardar la exportación completa, un archivo de varios GB con datos reservados que se borra una vez entregado.

## Criterio de aceptación

- Subida en streaming (multipart) que no carga el archivo entero en memoria.
- Tipo `application/x-tar` (o `application/zip`), verificado por su firma.
- Cifrado del lado del servidor (`ServerSideEncryption`, con KMS si el despliegue lo tiene).
- Un almacén o prefijo de exportaciones sin bloqueo COMPLIANCE y con vencimiento configurable. Los demás objetos siguen con su bloqueo de 60 años.
- Tests contra el MinIO de prueba: un archivo de más de 50 MB sube sin superar un tope de memoria, el objeto queda cifrado, el objeto de exportaciones no tiene retención y uno común la conserva.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); ADR 0002 y T0-18 (almacén S3).

## Notas

- Creada por T1-123 (2026-11-30). `plataforma/archivos` siempre la integra una persona.
