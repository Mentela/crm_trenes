---
id: T1-375
titulo: Datos de prueba: paquete que carga por las rutas de los módulos una concesión ficticia, con la red y los sucesos
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Pedido de Lorenzo, 2026-12-22: los datos reales van a venir de la operación de los trenes. Hasta entonces, todo el entorno es de testing, con datos de prueba realistas y sin valor productivo. Producción arranca después con una base nueva: nada de lo que carga esta tarea pasa a producción. Hoy no hay ninguno: al abrir la aplicación en local, todas las pantallas están vacías. Sirven para usar el sistema, mostrarlo en la demo de cierre de etapa y encontrar problemas que los tests no ven.

## Criterio de aceptación

- Paquete nuevo `@crm/datos-de-prueba` en `apps/datos-de-prueba`. `pnpm --filter @crm/datos-de-prueba cargar` deja la base local con una concesión ficticia y termina con un resumen de lo que cargó.
- **Carga por las rutas de los módulos** (`@crm/<modulo>/http`, montadas en el propio paquete), con usuarios que tienen el rol que pide cada acción. Nunca con SQL ni salteando un permiso: así quedan la auditoría encadenada y los eventos, igual que en el uso real. Un test verifica la cadena de auditoría después de cargar.
- **No puede tocar una base que importe.** Se niega, sin escribir nada, si `NODE_ENV` es `production`, si el servidor de la base no es local o si la base ya tiene sucesos que no cargó este paquete. Cada caso tiene su test.
- **Repetible:** la misma semilla da los mismos datos. Correrlo dos veces no duplica nada. Las fechas son relativas a una fecha de referencia que se puede pasar, para que siempre haya relojes corriendo, por vencer y vencidos.
- **Red:** tramos, estaciones, pasos a nivel y obras de arte de las tres líneas (Belgrano, San Martín y Urquiza). Los nombres y las progresivas salen de `docs/fuentes/` cuando están; lo inventado se reconoce como tal.
- **Sucesos:** al menos 40, repartidos en las tres líneas y en los últimos 12 meses, de los distintos tipos y gravedades, en todos los estados. Incluye por lo menos: un hecho relevante comunicado a tiempo, uno fuera de plazo y uno con el reloj corriendo (contrato 24.3.1); un arrollamiento en un paso a nivel; un paso a nivel con recurrencia; un expediente completo y firmado; y uno con datos reservados.
- **Nadie es real.** Personas, documentos, patentes, teléfonos y correos inventados, con formatos que no puedan ser de alguien: DNI fuera de los rangos que se asignan y correos en `.example`. Todo texto libre y todo PDF empieza con «DATO DE PRUEBA». Un test recorre lo cargado y lo comprueba.
- **Arranque vacío:** un test abre las listas principales de red y sucesos sobre una base recién migrada y sin datos, y ninguna falla. Producción arranca sin sucesos, y una línea puede quedar sin cargar.
- `README.md` del paquete: cómo cargar, con qué usuario entrar para ver cada cosa y cómo volver a empezar.

## Notas

- Los usuarios son los del realm de desarrollo (`plataforma/identidad/keycloak/realm-crm.json`), para que quien entra a la web vea lo cargado. Si falta un usuario para un rol, se anota acá y se abre una tarea de `plataforma/identidad`; no se agrega en esta.
- Los PDF van al MinIO local, donde quedan retenidos. No apuntar nunca a un almacén que no sea local.
- No se agrega un comando al `package.json` de la raíz: es un archivo de control.
- Fecha de referencia por omisión: hoy. Si un módulo no acepta una fecha pasada, se respeta su regla y se anota; no se la esquiva.
