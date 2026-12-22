---
id: T1-375
titulo: Datos de prueba: paquete que carga por las rutas de los módulos una concesión ficticia, con la red y los sucesos
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de Lorenzo, 2026-12-22: los datos reales van a venir de la operación de los trenes. Hasta entonces, todo el entorno es de testing, con datos de prueba realistas y sin valor productivo. Producción arranca después con una base nueva: nada de lo que carga esta tarea pasa a producción. Hoy no hay ninguno: al abrir la aplicación en local, todas las pantallas están vacías. Sirven para usar el sistema, mostrarlo en la demo de cierre de etapa y encontrar problemas que los tests no ven.

## Criterio de aceptación

- Paquete nuevo `@crm/datos-de-prueba` en `apps/datos-de-prueba`. `pnpm --filter @crm/datos-de-prueba cargar` deja la base local con una concesión ficticia y termina con un resumen de lo que cargó.
- **Carga por las rutas de los módulos** (`@crm/<modulo>/http`, montadas en el propio paquete), con usuarios que tienen el rol que pide cada acción. Nunca con SQL ni salteando un permiso: así quedan la auditoría encadenada y los eventos, igual que en el uso real. Un test verifica la cadena de auditoría después de cargar.
- **No puede tocar una base que importe: solo listas blancas.** Producción arranca con los maestros cargados y sin sucesos, y un túnel la muestra como `localhost`: buscar señales de peligro no alcanza. Lo cargado va a la auditoría encadenada y a un almacén COMPLIANCE, de donde ya no se borra. Se niega sin escribir nada, en ninguna parte, si no se cumplen **todas** estas condiciones, sin variable ni opción que las saltee:
  - `NODE_ENV` es `development` o `test` (sin definir, se niega);
  - la base escucha en loopback o en un socket unix, y se llama `crm` o `crm_*`;
  - la base tiene la marca `entorno=pruebas`. La marca se guarda en un esquema propio del paquete y se crea solo si **ningún** módulo tiene datos. Una base con `entorno=produccion`, o con cualquier dato y sin marca, se rechaza;
  - el almacén S3 y Keycloak están en loopback, y el STC es el simulador.
  Un test por cada caso, incluidos «maestros cargados sin sucesos» y «túnel a localhost sin `NODE_ENV`».
- **Qué cuenta como dato:** toda fila que no esté en una base recién migrada. Las migraciones ya siembran algunas (la cabeza de la auditoría, los aspectos de ambiente, el cursor de sucesos, pg-boss), y esas no cuentan. Se comprueba migrando una base vacía y comparándola con la de destino, tabla por tabla y en **todos** los esquemas; un test lo prueba. Una tabla que la comparación no conoce hace que se niegue.
- **Con la credencial de la aplicación.** Se conecta con el rol `crm_app` (test sobre `current_user`); solo la marca y las migraciones usan otra. La identidad sale de tokens del realm de desarrollo o del verificador de pruebas que ya existe: no se crea otro modo de autenticación. Quien registra y quien aprueba son usuarios distintos.
- **Fuera de producción.** `apps/api` y `apps/worker` no dependen de `@crm/datos-de-prueba`, y el paquete no entra en la imagen de producción. Un test mira los `package.json`.
- **Repetible:** la misma semilla da los mismos datos. Correrlo dos veces no duplica nada. Las fechas son relativas a una fecha de referencia que se puede pasar, para que siempre haya relojes corriendo, por vencer y vencidos.
- **Red:** tramos, estaciones, pasos a nivel y obras de arte de las tres líneas (Belgrano, San Martín y Urquiza). Los nombres y las progresivas salen de `docs/fuentes/` cuando están; lo inventado se reconoce como tal.
- **Sucesos:** al menos 40, repartidos en las tres líneas y en los últimos 12 meses, de los distintos tipos y gravedades, en todos los estados. Incluye por lo menos: un hecho relevante comunicado a tiempo, uno fuera de plazo y uno con el reloj corriendo (contrato 24.3.1); un arrollamiento en un paso a nivel; un paso a nivel con recurrencia; un expediente completo y firmado; y uno con datos reservados.
- **Nadie es real, y se puede comprobar** (Ley 25.326, arts. 2 y 4). Un test por cada campo recorre lo cargado:
  - DNI en un rango fijo que no se asigna;
  - CUIT y CUIL con un prefijo inexistente o el dígito verificador inválido; si un módulo valida el dígito, el README dice qué se usa en su lugar;
  - legajos y patentes que empiezan con «PRUEBA-», y teléfonos con una característica inexistente; si un módulo exige otro formato, se usa el más cercano que no pueda ser de nadie y se anota;
  - correos solo en `example.org`, `example.com` o `.example`;
  - nombres de una lista ficticia del paquete, nunca tomados de `docs/fuentes/`;
  - «DATO DE PRUEBA» al principio de todo texto libre y de todo PDF, y en cada entidad raíz (cada suceso, tramo y demás).
- **Arranque vacío:** un test abre las listas principales de red y sucesos sobre una base recién migrada y sin datos, y ninguna falla. Producción arranca sin sucesos, y una línea puede quedar sin cargar.
- `README.md` del paquete: cómo cargar, con qué usuario entrar para ver cada cosa y cómo volver a empezar.

## Notas

- **Sensible** (sesión de revisión, 2026-12-22): escribe en la auditoría encadenada y en un almacén COMPLIANCE, usa identidad, y sus controles protegen producción. Necesita «apta» y la sección «Para la revisión final».
- Los usuarios son los del realm de desarrollo (`plataforma/identidad/keycloak/realm-crm.json`), para que quien entra a la web vea lo cargado. Si falta un usuario para un rol, se anota acá y se abre una tarea de `plataforma/identidad`; no se agrega en esta.
- Los PDF van al MinIO local, donde quedan retenidos. No apuntar nunca a un almacén que no sea local.
- No se agrega un comando al `package.json` de la raíz: es un archivo de control.
- Fecha de referencia por omisión: hoy. Si un módulo no acepta una fecha pasada, se respeta su regla y se anota; no se la esquiva.
