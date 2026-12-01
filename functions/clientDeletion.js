// Eliminación permanente de un cliente que nunca se usó.
//
// Es la única vía de borrado de clientes: firestore.rules mantiene
// create/update/delete en false y esta Function usa Admin SDK. Solo OWNER y
// ADMIN activos del negocio pueden usarla y la palabra de confirmación se exige
// también en el backend (SPEC 001, enmienda 2026-12-01). Mismo patrón que
// eliminarProveedor (providerDeletion.js).
//
// Una sola transacción: lee el cliente, su reserva fiscal y todas las
// colecciones que pueden referenciarlo; si no hay dependencias borra el cliente
// y libera la reserva fiscal. El documento del cliente es el punto de
// serialización frente a quien crea una cotización, venta, trabajo, vehículo,
// OT o paciente: todas esas Functions lo leen dentro de su propia transacción,
// así que no puede quedar un documento apuntando a un cliente inexistente.
const {BUSINESS_MANAGEMENT_ROLES} = require("./rbac");
const {
  adaptStoredFiscalIdentifier,
  getFiscalReservationKey,
} = require("./fiscalIdentifier");
const {
  assertReservationOwner,
  assertStoredClient,
  validateClienteId,
} = require("./clientPersistence");

const DELETE_CONFIRMATION_WORD = "permanente";
// Tope de documentos contados por consulta; solo afecta al mensaje de rechazo.
const DEPENDENCY_COUNT_LIMIT = 50;

// Los registros de módulos que dependen del rubro (vehículos, órdenes de trabajo, pacientes y citas) llevan una
// etiqueta genérica ("otro registro"): ni los mensajes ni la ficha nombran el módulo.
// Cada dependencia se busca por el id directo y por el id dentro de la copia
// histórica, porque los documentos antiguos pueden traer solo uno de los dos.
// Los campos clientId y cliente.clientId son legacy de cotizaciones.
const DEPENDENCIES = Object.freeze([
  {
    collection: "cotizaciones",
    fields: ["clienteId", "cliente.clienteId", "clientId", "cliente.clientId"],
    singular: "cotización",
    plural: "cotizaciones",
  },
  {
    collection: "ventas",
    fields: ["clienteId", "clienteSnapshot.clienteId"],
    singular: "venta",
    plural: "ventas",
  },
  {
    collection: "trabajos",
    fields: ["clienteId", "clienteSnapshot.clienteId"],
    singular: "trabajo",
    plural: "trabajos",
  },
  {
    collection: "vehiculos",
    fields: ["clienteId"],
    singular: "otro registro",
    plural: "otros registros",
  },
  {
    collection: "ordenesTrabajo",
    fields: ["clienteId"],
    singular: "otro registro",
    plural: "otros registros",
  },
  {
    collection: "pacientesVeterinarios",
    fields: ["tutorClienteId"],
    singular: "otro registro",
    plural: "otros registros",
  },
  {
    collection: "citasVeterinarias",
    fields: ["tutorClienteId"],
    singular: "otro registro",
    plural: "otros registros",
  },
]);

// Una consulta por cada campo de cada dependencia. `selectFor(dependency)` elige los
// campos que se leen (ninguno por omisión: solo importa que el documento exista).
// La comparten eliminarCliente y obtenerHistorialCliente para que lo que la ficha
// dice del historial coincida siempre con lo que el borrado rechaza.
function buildDependencyQueries(businessRef, clienteId, selectFor = () => []) {
  return DEPENDENCIES.map((dependency) => ({
    dependency,
    queries: dependency.fields.map((field) =>
      businessRef.collection(dependency.collection)
        .where(field, "==", clienteId)
        .select(...selectFor(dependency))
        .limit(DEPENDENCY_COUNT_LIMIT)
    ),
  }));
}

// Une los documentos de las consultas de una dependencia sin contar dos veces el
// mismo (un documento puede traer el id en varios campos).
function mergeDependencyDocs(snapshots) {
  const byId = new Map();
  snapshots.forEach((snapshot) => snapshot.docs.forEach((doc) => byId.set(doc.id, doc)));
  return {
    docs: [...byId.values()],
    limitado: snapshots.some((snapshot) => snapshot.size >= DEPENDENCY_COUNT_LIMIT),
  };
}

function isDeleteConfirmed(value) {
  return String(value ?? "").trim().toLowerCase() === DELETE_CONFIRMATION_WORD;
}

function buildBlockedMessage(found) {
  // Las dependencias con la misma etiqueta (los "otros registros") se suman en una sola parte.
  const grouped = new Map();
  found.forEach(({cantidad, limitado, singular, plural}) => {
    const current = grouped.get(plural) || {cantidad: 0, limitado: false, singular, plural};
    current.cantidad += cantidad;
    current.limitado = current.limitado || Boolean(limitado);
    grouped.set(plural, current);
  });
  const parts = [...grouped.values()].map(({cantidad, limitado, singular, plural}) => {
    if (limitado) return `${cantidad} o más ${plural}`;
    return `${cantidad} ${cantidad === 1 ? singular : plural}`;
  });
  return "No se puede eliminar el cliente porque tiene historial: " +
    `${parts.join(", ")}. Solo se puede archivar.`;
}

async function eliminarClienteHandler(
  request,
  {db, HttpsError, requireBusinessAccess}
) {
  const context = await requireBusinessAccess(
    request,
    {db, HttpsError},
    {roles: BUSINESS_MANAGEMENT_ROLES}
  );
  const clienteId = validateClienteId(request?.data?.clienteId, HttpsError);
  if (!isDeleteConfirmed(request?.data?.confirmacion)) {
    throw new HttpsError(
      "invalid-argument",
      `Escribe «${DELETE_CONFIRMATION_WORD}» para confirmar la eliminación.`
    );
  }

  const {businessId, businessRef} = context;
  const clienteRef = businessRef.collection("clientes").doc(clienteId);
  const dependencyQueries = buildDependencyQueries(businessRef, clienteId);

  return db.runTransaction(async (transaction) => {
    const [clientSnapshot, ...dependencySnapshots] = await Promise.all([
      transaction.get(clienteRef),
      ...dependencyQueries.map(({queries}) =>
        Promise.all(queries.map((query) => transaction.get(query)))
      ),
    ]);
    const stored = assertStoredClient(clientSnapshot, businessId, HttpsError);

    const found = [];
    dependencyQueries.forEach(({dependency}, index) => {
      const {docs, limitado} = mergeDependencyDocs(dependencySnapshots[index]);
      if (docs.length === 0) return;
      found.push({
        coleccion: dependency.collection,
        cantidad: docs.length,
        limitado,
        singular: dependency.singular,
        plural: dependency.plural,
      });
    });
    if (found.length > 0) {
      throw new HttpsError(
        "failed-precondition",
        buildBlockedMessage(found),
        {
          dependencias: found.map(({coleccion, cantidad, limitado}) => ({
            coleccion,
            cantidad,
            limitado,
          })),
        }
      );
    }

    const fiscal = adaptStoredFiscalIdentifier(
      stored,
      context.businessSnapshot.data()?.paisCodigo
    );
    const reservationKey = getFiscalReservationKey(
      fiscal.paisCodigo,
      fiscal.identificadorFiscalNormalizado
    );
    if (!reservationKey) {
      throw new HttpsError(
        "failed-precondition",
        "La identificación fiscal almacenada del cliente es inválida."
      );
    }
    const reservationRef = businessRef
      .collection("clientRutKeys")
      .doc(reservationKey);
    const reservationSnapshot = await transaction.get(reservationRef);
    assertReservationOwner(
      reservationSnapshot,
      {clienteId, businessId, fiscal},
      HttpsError
    );

    transaction.delete(clienteRef);
    transaction.delete(reservationRef);

    return {clienteId, reservaLiberada: true};
  });
}

module.exports = {
  DELETE_CONFIRMATION_WORD,
  DEPENDENCIES,
  DEPENDENCY_COUNT_LIMIT,
  buildDependencyQueries,
  mergeDependencyDocs,
  eliminarClienteHandler,
  isDeleteConfirmed,
};
