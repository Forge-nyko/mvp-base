// Historial de un cliente para su ficha (SPEC 001, enmienda 2026-12-01).
//
// Solo lectura. Cuenta lo que referencia al cliente en las mismas siete colecciones
// que bloquean eliminarCliente (clientDeletion.js comparte la búsqueda), así que
// `puedeEliminar` coincide siempre con lo que el borrado aceptaría. Se resuelve en
// el servidor porque el rol del usuario puede no leer todas esas colecciones
// (por ejemplo, VENTAS no lee Trabajos ni los módulos según el rubro).
//
// Cotizaciones, ventas y trabajos devuelven además los más recientes para enlazarlos,
// y solo si el usuario puede abrir ese módulo. El resto de los registros (módulos que
// dependen del rubro) va solo como cantidades con una etiqueta genérica. El tope de la búsqueda es el mismo del borrado (50: «50 o más»).
const {assertStoredClient, validateClienteId} = require("./clientPersistence");
const {buildDependencyQueries, mergeDependencyDocs} = require("./clientDeletion");

const READ_ROLES = Object.freeze(["OWNER", "ADMIN", "VENTAS", "MEMBER"]);
const RECENT_LIMIT = 5;

// Colecciones con enlace en la ficha. `roles` son los que abren ese módulo siempre; un
// MEMBER con perfil lo abre si el perfil incluye `moduleId`.
const LINKED_GROUPS = Object.freeze({
  cotizaciones: {moduleId: "cotizaciones", roles: ["OWNER", "ADMIN", "VENTAS"], fields: ["numero", "estado", "creadoEn"]},
  ventas: {moduleId: "ventas", roles: ["OWNER", "ADMIN", "VENTAS"], fields: ["numero", "estado", "creadoEn"]},
  trabajos: {moduleId: "trabajos", roles: ["OWNER", "ADMIN"], fields: ["numero", "titulo", "estado", "creadoEn"]},
});

function toMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function canOpenModule(membership, group) {
  if (group.roles.includes(membership?.rol)) return true;
  return Boolean(membership?.profileId) &&
    Array.isArray(membership.modules) &&
    membership.modules.includes(group.moduleId);
}

function recentEntry(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    numero: typeof data.numero === "string" ? data.numero : "",
    titulo: typeof data.titulo === "string" ? data.titulo : "",
    estado: typeof data.estado === "string" ? data.estado : "",
    creadoEn: toMillis(data.creadoEn),
  };
}

async function obtenerHistorialClienteHandler(
  request,
  {db, HttpsError, requireBusinessAccess}
) {
  const context = await requireBusinessAccess(
    request,
    {db, HttpsError},
    {roles: READ_ROLES, moduleId: "clientes"}
  );
  const clienteId = validateClienteId(request?.data?.clienteId, HttpsError);
  const {businessId, businessRef, membership} = context;
  assertStoredClient(
    await businessRef.collection("clientes").doc(clienteId).get(),
    businessId,
    HttpsError
  );

  const dependencyQueries = buildDependencyQueries(
    businessRef,
    clienteId,
    (dependency) => LINKED_GROUPS[dependency.collection]?.fields || []
  );
  const merged = await Promise.all(
    dependencyQueries.map(async ({dependency, queries}) => ({
      dependency,
      ...mergeDependencyDocs(await Promise.all(queries.map((query) => query.get()))),
    }))
  );

  const result = {clienteId};
  const others = [];
  let total = 0;
  merged.forEach(({dependency, docs, limitado}) => {
    total += docs.length;
    const group = LINKED_GROUPS[dependency.collection];
    if (!group) {
      if (docs.length > 0) {
        others.push({
          coleccion: dependency.collection,
          cantidad: docs.length,
          limitado,
          singular: dependency.singular,
          plural: dependency.plural,
        });
      }
      return;
    }
    const canOpen = canOpenModule(membership, group);
    result[dependency.collection] = {
      cantidad: docs.length,
      limitado,
      puedeAbrir: canOpen,
      recientes: canOpen
        ? docs.map(recentEntry).sort((a, b) => b.creadoEn - a.creadoEn).slice(0, RECENT_LIMIT)
        : [],
    };
  });
  result.otros = others;
  result.total = total;
  result.puedeEliminar = total === 0;
  return result;
}

module.exports = {LINKED_GROUPS, obtenerHistorialClienteHandler};
