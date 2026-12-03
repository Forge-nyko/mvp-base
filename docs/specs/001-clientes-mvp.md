# Objetivo

Administrar clientes registrados por empresa y utilizarlos posteriormente en cotizaciones, ventas y reportes.

## Enmienda multipaís pre-V1

Desde el modelo 2, los clientes nuevos persisten `paisCodigo`,
`identificadorFiscalTipo`, `identificadorFiscalValor` e
`identificadorFiscalNormalizado`. Functions deriva el país del negocio
autorizado: CL valida RUT, BO NIT, BR CPF/CNPJ, PE RUC y los demás países una
identificación fiscal genérica. La unicidad sigue siendo por negocio en
`clientRutKeys`, nombre interno conservado por compatibilidad.

Los documentos modelo 1 con `rut`/`rutNormalizado` y sus reservas continúan
operables sin migración. Las referencias a RUT del resto de esta SPEC describen
CL/legacy; para documentos nuevos prevalece esta enmienda.

# Estado

- Etapas 1, 2 y 3 terminadas.
- Dominio, Cloud Functions, reglas de Firestore, servicio, interfaz y pruebas implementadas.
- Flujo de administración verificado manualmente con rol `OWNER`.
- Integración autoritativa con Cotizaciones terminada.

# Modelo Firestore

Colección operacional:

```text
negocios/{businessId}/clientes/{clienteId}
```

Campos:

- `modeloClienteVersion`
- `clienteId`
- `negocioId`
- `tipoCliente`
- `rut`
- `rutNormalizado`
- `nombreRazonSocial`
- `giro`
- `email`
- `telefono`
- `direccion`
- `regionCodigo`
- `regionNombre`
- `comunaCodigo`
- `comunaNombre`
- `personaContacto`
- `notas`
- `estado`
- `creadoPorUid`
- `actualizadoPorUid`
- `creadoEn`
- `actualizadoEn`
- `archivadoEn`

Colección interna de reservas:

```text
negocios/{businessId}/clientRutKeys/{rutNormalizado}
```

Esta colección impide RUT duplicados dentro de una empresa. Se administra mediante transacciones y no es accesible desde el SDK cliente. La reserva se mantiene al archivar; cuando el RUT cambia correctamente, el nuevo se reserva y el anterior se libera dentro de la misma transacción.

# Identificador canónico

- El campo persistido es `clienteId`.
- `clientId` solo puede leerse mediante adaptadores como compatibilidad legacy.
- Los documentos nuevos no deben guardar ambos nombres.

# Permisos

Pueden leer clientes los miembros activos con rol:

- `OWNER`;
- `ADMIN`;
- `MEMBER`.

Las escrituras se realizan exclusivamente mediante Cloud Functions. Solo `OWNER` y `ADMIN` pueden crear, actualizar, archivar o reactivar clientes. Un usuario sin membresía activa no tiene acceso.

No existe eliminación física de clientes.

# Operaciones

Las operaciones disponibles son:

- `crearCliente`;
- `actualizarCliente`;
- `archivarCliente`;
- `reactivarCliente`.

Cada operación valida autenticación, membresía activa, existencia y estado activo del negocio, `businessId` y rol autorizado. El backend usa una lista cerrada de campos, valida y normaliza el RUT, genera timestamps de servidor y ejecuta las modificaciones relacionadas con reservas dentro de transacciones atómicas.

Archivar y reactivar son idempotentes cuando cliente y reserva ya tienen el estado solicitado: responden con `sinCambios: true` y no reescriben documentos. Una inconsistencia entre el cliente y su reserva produce `failed-precondition` sin escrituras parciales.

# Contrato frontend

`clientService.js` construye los datos editables con:

```js
buildClientMutationPayload(raw)
```

El payload contiene exclusivamente:

- `tipoCliente`
- `rut`
- `nombreRazonSocial`
- `giro`
- `email`
- `telefono`
- `direccion`
- `regionCodigo`
- `regionNombre`
- `comunaCodigo`
- `comunaNombre`
- `personaContacto`
- `notas`

Nunca debe enviar `modeloClienteVersion`, `rutNormalizado`, `estado`, `clienteId`, `negocioId` ni campos de auditoría. Estos valores son autoritativos del backend.

# Consulta

La lectura de la colección debe incluir:

```js
where("negocioId", "==", businessId)
```

Firestore Rules no funciona como filtro. Una consulta sin una condición que garantice los permisos puede ser rechazada aunque los documentos existentes parezcan válidos.

# Interfaz

- Ruta `/clientes` y opción Clientes en la navegación.
- Lista y búsqueda por nombre o RUT.
- Creación, edición, archivado y reactivación.
- Estados activo y archivado.
- Vista de solo lectura para `MEMBER`.
- Estados de carga, vacío, error y permisos.
- Diseño responsive y accesible coherente con los estilos interiores.

# Integración con cotizaciones

- Una cotización nueva exige seleccionar un cliente activo registrado.
- El frontend envía `clienteId`; Functions lee el cliente dentro del negocio autorizado y construye el snapshot histórico.
- Se persisten `clienteId` y los datos históricos relevantes sin confiar en un snapshot enviado por el frontend.
- Editar o archivar el cliente no modifica cotizaciones anteriores.
- Al editar un borrador, mantener el mismo cliente conserva el snapshot; cambiarlo explícitamente obtiene uno nuevo.
- Las cotizaciones legacy sin `clienteId` siguen siendo válidas, editables y se muestran como cliente histórico no vinculado.
- La especificación detallada está en `docs/specs/002-clientes-cotizaciones.md`.

# Pendientes conocidos

- Definir formalmente la política para RUT con cuerpos inferiores a siete dígitos. La validación actual admite cuerpos de siete u ocho dígitos.
- Completar una revisión manual responsive y de accesibilidad en los anchos objetivo del proyecto.

# Pruebas ya cubiertas

- RUT válido e inválido y normalización.
- Creación por `OWNER` y `ADMIN`.
- Rechazo de `MEMBER` y usuarios sin membresía.
- Aislamiento multiempresa.
- Duplicidad y creación concurrente con el mismo RUT.
- Edición sin cambiar RUT y cambio de RUT con liberación de la reserva anterior.
- Detección de reservas corruptas sin escrituras parciales.
- Archivado, reactivación e idempotencia válida.
- Escrituras directas a clientes bloqueadas.
- Lectura y escritura de `clientRutKeys` bloqueadas, incluidas consultas.
- Catch-all de subcolecciones desconocidas cerrado.
- Payload frontend permitido.
- Rechazo de campos desconocidos y autoritativos enviados por el cliente.
- Selección de clientes activos por nombre o RUT con aislamiento por negocio.
- Rechazo de cotizaciones nuevas sin cliente, con cliente inexistente, archivado o de otro negocio.
- Snapshot de cliente construido por Functions e independiente de ediciones posteriores.
- Conservación del snapshot al editar con el mismo cliente, incluso si fue archivado.
- Renovación del snapshot solo ante un cambio explícito de cliente.
- Edición de cotizaciones legacy sin migración automática.

# Criterios de aceptación final

El alcance funcional de Clientes y su integración con Cotizaciones está implementado. Quedan como decisiones o verificaciones finales:

- cerrar la política formal de RUT indicada arriba;
- completar la revisión manual responsive y de accesibilidad;
- ejecutar la validación manual de roles adicionales cuando forme parte del protocolo de aceptación.

# Enmienda 2026-12-01: eliminación permanente de clientes sin historial

Motivo: poder quitar clientes creados por error o duplicados que nunca se
usaron, sin dejar basura en el listado ni un RUT reservado para siempre.
Archivar sigue disponible y es la vía para clientes con historial. Esta
enmienda reemplaza únicamente los puntos que se indican; el resto de la SPEC y
sus invariantes siguen vigentes (AGENTS.md y SPEC 016: no se eliminan
físicamente registros referenciados ni se reescribe historia).

- **Reemplaza** «No existe eliminación física de clientes» (sección Modelo
  Firestore). Ahora existe una única vía de eliminación física, la Function
  `eliminarCliente`, y solo para un cliente sin historial. Las Rules siguen sin
  permitir escrituras de clientes desde el SDK cliente (`delete` directo
  denegado) y no cambian los índices (consultas de igualdad sobre un campo).
- **Roles**: eliminan permanentemente solo `OWNER` y `ADMIN`
  (`BUSINESS_MANAGEMENT_ROLES`). Crear, editar, archivar y reactivar siguen con
  los roles vigentes de escritura de clientes. El rol se valida en el
  servidor; la interfaz solo oculta el botón.
- **`eliminarCliente`**: exige membresía activa de `OWNER`/`ADMIN` y que el
  usuario escriba la palabra «permanente» (validada también en el backend).
  Una sola transacción lee el cliente, su reserva fiscal y las dependencias, y
  si no hay ninguna borra el cliente y libera la reserva en `clientRutKeys`.
  El RUT queda libre para volver a registrarse. Responde
  `{clienteId, reservaLiberada}`. Funciona con clientes activos y archivados.
- **Cliente con historial** (se busca por el id directo y por el id dentro de
  la copia histórica, porque los documentos antiguos pueden traer solo uno):
  `cotizaciones` (`clienteId`, `cliente.clienteId` y los legacy `clientId` y
  `cliente.clientId`), `ventas` y `trabajos` (`clienteId`,
  `clienteSnapshot.clienteId`), `vehiculos` y `ordenesTrabajo` (`clienteId`,
  Taller), `pacientesVeterinarios` y `citasVeterinarias` (`tutorClienteId`,
  Veterinaria). Cualquier estado cuenta (también borradores y anulados). Si
  hay alguna, la Function responde `failed-precondition` con la cantidad por
  tipo («…tiene historial: 2 cotizaciones, 1 venta. Solo se puede archivar.»;
  los registros de módulos que dependen del rubro se suman con la etiqueta
  genérica «otros registros», sin nombrar el módulo) y no borra nada. Las atenciones veterinarias no guardan el cliente (llegan por
  el paciente) y las cotizaciones y clientes legacy de `usuarios/{uid}/` no
  pertenecen a este modelo.
- **Carrera**: las Functions que crean cotizaciones, ventas, trabajos,
  vehículos, órdenes de trabajo y pacientes leen el documento del cliente
  dentro de su propia transacción, de modo que Firestore serializa esas
  operaciones con el borrado: o gana la creación y el borrado se rechaza, o
  gana el borrado y la creación falla porque el cliente ya no existe. No puede
  quedar un documento apuntando a un cliente inexistente.
- **Auditoría**: el módulo de Clientes no tiene registro de eventos y esta
  enmienda no agrega uno; la eliminación no deja constancia persistente.
- **Interfaz**: «Eliminar permanentemente» está en el menú «⋯» de la fila (junto
  a Archivar o Reactivar) de clientes activos y archivados, visible solo para
  `OWNER` y `ADMIN`, con diálogo que advierte que es permanente y pide escribir
  «permanente». Si el servidor rechaza por historial, el diálogo muestra el
  motivo y explica que solo se puede archivar. En la fila quedan a la vista
  Cotizar y Editar.
- **Ficha del cliente**: se abre solo con el nombre (botón accesible por
  teclado; ni la fila ni la tarjeta son clicables, igual que en Inventario), en un diálogo con todos los datos del cliente y una sección
  Historial. El historial lo entrega la Function de solo lectura
  `obtenerHistorialCliente` (roles que leen clientes), con las mismas siete
  colecciones que bloquean `eliminarCliente`, de modo que «se puede eliminar»
  coincide con lo que el servidor acepta. Devuelve la cantidad de cotizaciones,
  ventas y trabajos con sus cinco más recientes, que enlazan a cada uno solo si
  el rol abre ese módulo, y el resto de los registros (módulos según el rubro)
  como una sola cantidad «Otros registros», sin enlaces ni nombres de módulo.
  Sin historial la ficha dice «Sin historial: este cliente aún no se ha usado
  en ningún documento ni registro» y ofrece eliminar; con historial lista solo
  los tipos de registro donde el cliente aparece («Este cliente aparece en
  cotizaciones y otros registros: no se puede eliminar, solo archivar») y deja
  «Eliminar permanentemente» deshabilitado con el motivo. No cambia Rules ni índices.
