---
id: T1-376
titulo: Datos de prueba: bienes, ambiente, acceso, peaje, tráfico y STC de la concesión ficticia
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-375]
requisitos: []
requiere_humano: true
---

## Objetivo

Completar los datos de prueba de [T1-375](T1-375-datos-de-prueba-paquete-y-carga-de-la-red-y-los-sucesos.md) con el resto de los módulos de la etapa 1.

## Criterio de aceptación

- **Bienes:** al menos 60 bienes de clases y estados distintos, con un relevamiento conjunto cerrado, un inventario inicial con su acta, observaciones con foto, ocupaciones, y reclamos en cada estado (uno con acta de constatación).
- **Ambiente:** línea de base y SGAS presentados, un pasivo preexistente comunicado y un pedido de la AC con respuesta y otro sin responder.
- **Acceso, peaje y tráfico:** un registro de cada cosa que sus rutas permiten cargar hoy, con casos en cada estado.
- **STC:** un sistema conectado con el simulador y su licencia. Nunca un sistema real.
- **Vale todo lo que exige T1-375, en cada módulo:** por sus rutas y con `crm_app`, repetible, quien registra y quien aprueba distintos, sin personas reales (un test por campo) y marcado como dato de prueba.
- **Las mismas listas blancas, sin excepción,** y la misma admisión de T1-375: solo una base con la marca `entorno=pruebas` o sin migrar. No hay comparación de tablas. Una base marcada por una versión anterior del paquete se completa con lo nuevo.
- **Arranque vacío:** el test de T1-375 sobre una base sin datos suma las listas de estos módulos.
- El `README.md` del paquete suma con qué usuario se ve cada cosa.

## Notas

- **Sensible** (sesión de revisión, 2026-12-22): escribe en la auditoría encadenada y en un almacén COMPLIANCE, usa identidad, y sus controles protegen producción. Necesita «apta» y la sección «Para la revisión final».
- Si a un módulo le falta la ruta para cargar algo, no se carga por otro lado: se anota acá.
