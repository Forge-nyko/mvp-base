import assert from "node:assert/strict";
import {createRequire} from "node:module";
import fs from "node:fs";
import {
  adaptStoredClient,
  buildClientMutationPayload,
  formatChileanRut,
  getClientFieldErrors,
  getClientRutKey,
  isValidChileanRut,
  matchesClientSearch,
  normalizeChileanRut,
  normalizeClientInput,
} from "../src/domain/clientModel.mjs";
import {
  formatContactPhoneInput,
  getContactEmailHref,
  getContactPhoneError,
  getContactPhoneLinks,
  normalizeContactPhone,
} from "../src/domain/contactFormatting.mjs";

const require = createRequire(import.meta.url);
const serverContactFormatting = require("../functions/contactFormatting.js");

assert.equal(normalizeChileanRut("12.345.678-5"), "12345678-5");
assert.equal(normalizeChileanRut(" 12 345 678 5 "), "12345678-5");
assert.equal(formatChileanRut("123456785"), "12.345.678-5");
assert.equal(formatChileanRut("764321985"), "76.432.198-5");
assert.equal(formatChileanRut("6000000k"), "6.000.000-K");
assert.equal(getClientRutKey("12.345.678-5"), "123456785");
console.log("OK RUT: normalización, formato y clave canónica");

assert.equal(isValidChileanRut("12.345.678-5"), true);
assert.equal(isValidChileanRut("6.000.000-K"), true);
assert.equal(isValidChileanRut("12.345.678-9"), false);
assert.equal(isValidChileanRut("1234"), false);
console.log("OK RUT: acepta dígitos válidos y rechaza RUT inválidos");

const normalized = normalizeClientInput({
  tipoCliente: " EMPRESA ",
  rut: "12.345.678-5",
  nombreRazonSocial: "  Servicios   del Sur SpA  ",
  giro: "Tecnología",
  email: " CONTACTO@EXAMPLE.CL ",
  telefono: "+56 9 1234 5678",
  direccion: "Av. Siempre Viva 123",
  regionCodigo: "13",
  regionNombre: "Metropolitana de Santiago",
  comunaCodigo: "13101",
  comunaNombre: "Santiago",
  personaContacto: "Ana Pérez",
  notas: "Cliente preferente",
});
assert.equal(normalized.tipoCliente, "empresa");
assert.equal(normalized.rut, "12.345.678-5");
assert.equal(normalized.rutNormalizado, "12345678-5");
assert.equal(normalized.paisCodigo, "CL");
assert.equal(normalized.identificadorFiscalTipo, "RUT");
assert.equal(normalized.identificadorFiscalNormalizado, "123456785");
assert.equal(normalized.nombreRazonSocial, "Servicios del Sur SpA");
assert.equal(normalized.email, "contacto@example.cl");
assert.equal(normalized.telefono, "+56 9 1234 5678");
console.log("OK cliente: normaliza el contrato del documento");

assert.equal(formatContactPhoneInput("+56 (9) 6123-4587", "CL"), "+56 9 6123 4587");
assert.equal(formatContactPhoneInput("961234587", "CL"), "+56 9 6123 4587");
assert.equal(normalizeContactPhone("02 2345 6789", "CL"), "+56 2 2345 6789");
assert.equal(getContactPhoneError("", "CL"), "");
assert.match(getContactPhoneError("+56 9 1234 567890", "CL"), /teléfono chileno válido/i);
assert.equal(normalizeContactPhone("+1 (202) 555-0100", "US"), "+12025550100");
assert.equal(
  serverContactFormatting.normalizeContactPhone("+56 (9) 6123-4587", "CL"),
  "+56 9 6123 4587"
);
assert.equal(
  serverContactFormatting.getContactPhoneError("+56 9 1234 567890", "CL"),
  getContactPhoneError("+56 9 1234 567890", "CL")
);
console.log("OK teléfono: formatea pegado, normaliza Chile y conserva multipaís");

assert.equal(getContactEmailHref(" contacto@example.cl "), "mailto:contacto@example.cl");
assert.equal(getContactEmailHref("sin-arroba"), "");
assert.equal(getContactEmailHref(""), "");
assert.deepEqual(getContactPhoneLinks("+56 9 6123 4587", "CL"), {
  tel: "tel:+56961234587",
  whatsapp: "https://wa.me/56961234587",
});
// Registro legacy sin normalizar: mismo resultado que el número guardado hoy.
assert.deepEqual(getContactPhoneLinks("961234587", "CL"), getContactPhoneLinks("+56 9 6123 4587", "CL"));
// Fijo chileno: se puede llamar, pero no se ofrece WhatsApp.
assert.deepEqual(getContactPhoneLinks("+56 2 2345 6789", "CL"), {tel: "tel:+56223456789", whatsapp: ""});
assert.deepEqual(getContactPhoneLinks("1234", "CL"), {tel: "", whatsapp: ""});
assert.deepEqual(getContactPhoneLinks("", "CL"), {tel: "", whatsapp: ""});
assert.deepEqual(getContactPhoneLinks("+1 (202) 555-0100", "US"), {
  tel: "tel:+12025550100",
  whatsapp: "https://wa.me/12025550100",
});
// Sin código internacional no hay forma segura de armar wa.me.
assert.deepEqual(getContactPhoneLinks("2025550100", "US"), {tel: "tel:2025550100", whatsapp: ""});
console.log("OK contacto: mailto, tel y WhatsApp solo para celulares");

const mutationPayload = buildClientMutationPayload({
  tipoCliente: " EMPRESA ",
  rut: "12.345.678-5",
  nombreRazonSocial: "  Servicios   del Sur SpA  ",
  giro: "Tecnología",
  email: " CONTACTO@EXAMPLE.CL ",
  telefono: "+56 9 1234 5678",
  direccion: "Av. Siempre Viva 123",
  regionCodigo: "13",
  regionNombre: "Metropolitana de Santiago",
  comunaCodigo: "13101",
  comunaNombre: "Santiago",
  personaContacto: "Ana Pérez",
  notas: "Cliente preferente",
});
assert.deepEqual(Object.keys(mutationPayload), [
  "tipoCliente",
  "paisCodigo",
  "identificadorFiscalTipo",
  "identificadorFiscalValor",
  "nombreRazonSocial",
  "giro",
  "email",
  "telefono",
  "direccion",
  "regionCodigo",
  "regionNombre",
  "comunaCodigo",
  "comunaNombre",
  "personaContacto",
  "notas",
]);
assert.equal(Object.hasOwn(mutationPayload, "modeloClienteVersion"), false);
assert.equal(Object.hasOwn(mutationPayload, "rutNormalizado"), false);
assert.equal(Object.hasOwn(mutationPayload, "rut"), false);
assert.equal(Object.hasOwn(mutationPayload, "estado"), false);
assert.equal(Object.hasOwn(mutationPayload, "clienteId"), false);
assert.equal(Object.hasOwn(mutationPayload, "negocioId"), false);
console.log("OK mutación: payload contiene exclusivamente campos editables");

assert.deepEqual(
  Object.keys(getClientFieldErrors({
    tipoCliente: "otro",
    rut: "12.345.678-9",
    nombreRazonSocial: "",
    email: "correo-invalido",
  })).sort(),
  ["email", "nombreRazonSocial", "rut", "tipoCliente"]
);
assert.throws(
  () => normalizeClientInput({ tipoCliente: "persona", rut: "1-9" }),
  (error) => error.code === "client/invalid-data"
);
console.log("OK cliente: valida campos obligatorios y correo");

const optionalContactErrors = getClientFieldErrors({
  tipoCliente: "empresa",
  rut: "12.345.678-5",
  nombreRazonSocial: "Cliente mínimo",
  email: "",
  telefono: "",
});
assert.deepEqual(optionalContactErrors, {});
assert.match(getClientFieldErrors({
  tipoCliente: "persona",
  rut: "6.000.000-K",
  nombreRazonSocial: "Persona",
  telefono: "+56 9 1234 567890",
}).telefono, /teléfono chileno válido/i);
console.log("OK mínimos: correo y teléfono vacíos no bloquean; teléfono excesivo sí");

assert.throws(
  () => normalizeClientInput({
    tipoCliente: "empresa",
    rut: "12.345.678-5",
    nombreRazonSocial: "Cliente inválido",
    giro: {valor: "Servicios"},
  }),
  (error) =>
    error.code === "client/invalid-data" && /debe ser texto/i.test(error.message)
);
assert.throws(
  () => normalizeClientInput({
    tipoCliente: "empresa",
    rut: "12.345.678-5",
    nombreRazonSocial: "Cliente inválido",
    telefono: ["+56", "9"],
  }),
  (error) =>
    error.code === "client/invalid-data" && /debe ser texto/i.test(error.message)
);
assert.throws(
  () => normalizeClientInput({
    tipoCliente: "empresa",
    rut: "12.345.678-5",
    nombreRazonSocial: "Cliente inválido",
    notas: "x".repeat(4001),
  }),
  (error) =>
    error.code === "client/invalid-data" && /4000 caracteres/i.test(error.message)
);
const lengthErrors = getClientFieldErrors({
  tipoCliente: "empresa",
  rut: "12.345.678-5",
  nombreRazonSocial: "Cliente inválido",
  notas: "x".repeat(4001),
});
assert.match(lengthErrors.notas, /4000 caracteres/i);
console.log("OK cliente: rechaza tipos no textuales y excesos sin truncar");

const adapted = adaptStoredClient({
  clientId: "legacy-client-id",
  tipoCliente: "persona",
  rut: "6.000.000-K",
  nombreRazonSocial: "María Muñoz",
  estado: "archivado",
});
assert.equal(adapted.clienteId, "legacy-client-id");
assert.equal(Object.hasOwn(adapted, "clientId"), false);
assert.equal(adapted.estado, "archivado");
assert.equal(matchesClientSearch(adapted, "maria"), true);
assert.equal(matchesClientSearch(adapted, "6000000k"), true);
assert.equal(matchesClientSearch(adapted, "empresa inexistente"), false);
const longSearchResult = matchesClientSearch(adapted, "x".repeat(501));
assert.equal(typeof longSearchResult, "boolean");
assert.doesNotThrow(() => matchesClientSearch(adapted, "x".repeat(800)));
assert.doesNotThrow(() => matchesClientSearch(adapted, null));
assert.doesNotThrow(() => matchesClientSearch(adapted, undefined));
assert.equal(matchesClientSearch(adapted, null), true);
assert.equal(matchesClientSearch(adapted, undefined), true);
console.log("OK compatibilidad: clientId solo se lee como alias y la búsqueda usa nombre/RUT");
console.log("OK búsqueda: entradas extensas, null y undefined son toleradas");

const clientsManager = fs.readFileSync("src/features/clients/ClientsManager.jsx", "utf8");
assert.match(clientsManager, /openCreateClient/);
assert.match(clientsManager, /<ClientFormDialog/);
console.log("OK navegación: Proyectos puede abrir el formulario existente de Nuevo cliente");

// Cotizar desde la lista: misma condición que protege /cotizaciones/nueva y
// cliente preseleccionado por el projectContext que NewQuotePage ya acepta.
const appSource = fs.readFileSync("src/app/App.jsx", "utf8");
assert.match(appSource, /<ClientsPage[\s\S]*?canCreateQuotes=\{canWriteQuotes\}/);
assert.match(clientsManager, /canQuote && client\.estado === "activo"/);
assert.match(clientsManager, /navigate\("\/cotizaciones\/nueva", \{\s*state: \{projectContext: \{clienteId: client\.clienteId, clienteSnapshot: client\}\}/);
const newQuotePage = fs.readFileSync("src/pages/NewQuotePage.jsx", "utf8");
assert.match(newQuotePage, /location\.state\?\.projectContext/);
console.log("OK cotizar: botón por fila solo con permiso de cotizaciones y cliente activo");

const legacyPersonPayload = buildClientMutationPayload({
  tipoCliente: "persona",
  rut: "6.000.000-K",
  nombreRazonSocial: "Persona legacy",
  giro: "Dato empresarial histórico",
  personaContacto: "Contacto histórico",
});
assert.equal(legacyPersonPayload.giro, "");
assert.equal(legacyPersonPayload.personaContacto, "");
const clientForm = fs.readFileSync("src/features/clients/ClientFormDialog.jsx", "utf8");
assert.match(clientForm, /const isCompany = values\.tipoCliente === "empresa"/);
assert.match(clientForm, /tipoCliente === "persona" \? \{giro: "", personaContacto: ""\}/);
assert.match(clientForm, /onChange=\{handleRutChange\}/);
assert.match(clientForm, /onChange=\{handlePhoneChange\}/);
// Los ejemplos de correo salen del helper por país (Chile conserva "Ej. contacto@empresa.cl" / "Ej. nombre@correo.cl").
assert.match(clientForm, /isCompany \? countryCopy\.clientCompanyEmailExample : countryCopy\.clientPersonEmailExample/);
assert.match(clientForm, /label=\{values\.tipoCliente === "persona" \? "Nombre completo" : "Razón social"\}/);
assert.doesNotMatch(clientForm, /client-form-field__optional/);
console.log("OK formulario: Empresa/Persona diferenciadas, formato vivo y sin datos ocultos residuales");

// Texto visible del vacío sin permiso: rol en español, nunca el código interno.
const clientsManagerSource = fs.readFileSync("src/features/clients/ClientsManager.jsx", "utf8");
assert.match(clientsManagerSource, /Propietario o Administrador pueden registrar el primer cliente/);
assert.doesNotMatch(clientsManagerSource, /OWNER o ADMIN/, "no debe reaparecer «OWNER o ADMIN» en textos visibles");
// Eliminación permanente (SPEC 001, enmienda 2026-12-01): helpers de interfaz, cableado y handler con base falsa.
{
  const {CLIENT_DELETE_CONFIRMATION_WORD, canDeleteClients, isClientDeleteConfirmed} = await import("../src/domain/clientModel.mjs");
  assert.equal(CLIENT_DELETE_CONFIRMATION_WORD, "permanente");
  assert.deepEqual(["OWNER", "ADMIN", "VENTAS", "MEMBER", "", undefined].map(canDeleteClients), [true, true, false, false, false, false]);
  assert.equal(canDeleteClients("admin"), true);
  assert.equal(isClientDeleteConfirmed(" Permanente "), true);
  assert.equal(isClientDeleteConfirmed("borrar"), false);
  assert.equal(isClientDeleteConfirmed(""), false);

  const clientsManagerDelete = fs.readFileSync("src/features/clients/ClientsManager.jsx", "utf8");
  assert.match(clientsManagerDelete, /const canDelete = canDeleteClients\(role\)/);
  assert.match(clientsManagerDelete, /\{canManage && canDelete && \(/);
  assert.match(clientsManagerDelete, /eliminarCliente\(businessId, deleteTarget\.clienteId, deleteConfirmation\)/);
  assert.match(clientsManagerDelete, /Esta acción es permanente y no se puede deshacer/);
  assert.match(clientsManagerDelete, /Si lo tiene, solo se puede archivar/);
  assert.match(clientsManagerDelete, /onArchive=\{\(item\) => setConfirmation\(\{client: item, action: "archive"\}\)\}/, "archivar se mantiene igual");
  const clientServiceSource = fs.readFileSync("src/services/clientService.js", "utf8");
  assert.match(clientServiceSource, /httpsCallable\(functions, "eliminarCliente"\)/);
  const indexSource = fs.readFileSync("functions/index.js", "utf8");
  assert.match(indexSource, /exports\.eliminarCliente = onCall\(/);
  assert.match(indexSource, /eliminarClienteHandler\(request, clientPersistenceDependencies\)/);
  assert.match(fs.readFileSync("firestore.rules", "utf8"), /match \/clientes\/\{clienteId\} \{[^}]*allow create, update, delete: if false;/s, "las reglas siguen sin permitir escrituras de clientes");

  const {DEPENDENCIES, eliminarClienteHandler} = require("../functions/clientDeletion.js");
  const {adaptStoredFiscalIdentifier, getFiscalReservationKey} = require("../functions/fiscalIdentifier.js");
  assert.deepEqual(DEPENDENCIES.map((entry) => entry.collection), ["cotizaciones", "ventas", "trabajos", "vehiculos", "ordenesTrabajo", "pacientesVeterinarios", "citasVeterinarias"]);

  class HttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
  const pick = (object, path) => path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), object);
  class FakeDb {
    constructor() { this.docs = new Map(); }
    seed(path, value) { this.docs.set(path, value); }
    snapshot(path) { const value = this.docs.get(path); return {id: path.split("/").at(-1), exists: value !== undefined, data: () => value, ref: {path}}; }
    runTransaction(work) {
      const deletes = [];
      const transaction = {
        get: async (target) => {
          if (target.filters) {
            const docs = [...this.docs.entries()]
              .filter(([path]) => path.startsWith(`${target.path}/`) && !path.slice(target.path.length + 1).includes("/"))
              .filter(([, value]) => target.filters.every(([field, expected]) => pick(value, field) === expected))
              .slice(0, target.max).map(([path]) => this.snapshot(path));
            return {docs, size: docs.length};
          }
          return this.snapshot(target.path);
        },
        delete: (ref) => { deletes.push(ref.path); },
      };
      return work(transaction).then((result) => { deletes.forEach((path) => this.docs.delete(path)); return result; });
    }
  }
  const collectionOf = (path) => ({
    path,
    filters: [],
    max: Infinity,
    doc: (id) => ({path: `${path}/${id}`, id}),
    where(field, operator, value) { assert.equal(operator, "=="); return {...this, filters: [...this.filters, [field, value]], select() { return this; }, limit(count) { return {...this, max: count, select() { return this; }}; }}; },
  });
  const businessId = "negocio-a";
  const businessRef = {collection: (name) => collectionOf(`negocios/${businessId}/${name}`)};
  const access = (role) => async (request, deps, {roles}) => {
    if (!roles.includes(role)) throw new deps.HttpsError("permission-denied", "Rol sin permiso.");
    return {businessId, businessRef, uid: "u1", businessSnapshot: {data: () => ({paisCodigo: "CL"})}};
  };
  const storedClient = {clienteId: "c1", negocioId: businessId, rut: "12.345.678-5", paisCodigo: "CL", estado: "activo", nombreRazonSocial: "Cliente"};
  const fiscal = adaptStoredFiscalIdentifier(storedClient, "CL");
  const reservationPath = `negocios/${businessId}/clientRutKeys/${getFiscalReservationKey(fiscal.paisCodigo, fiscal.identificadorFiscalNormalizado)}`;
  const fresh = () => {
    const db = new FakeDb();
    db.seed(`negocios/${businessId}/clientes/c1`, {...storedClient});
    db.seed(reservationPath, {clienteId: "c1", negocioId: businessId, identificadorFiscalNormalizado: fiscal.identificadorFiscalNormalizado, estadoCliente: "activo"});
    return db;
  };
  const run = (db, role, data) => eliminarClienteHandler({data}, {db, HttpsError, requireBusinessAccess: access(role)});
  const rejects = (promise, code, pattern) => assert.rejects(promise, (error) => error.code === code && (!pattern || pattern.test(error.message)));

  let db = fresh();
  assert.deepEqual(await run(db, "OWNER", {clienteId: "c1", confirmacion: "permanente"}), {clienteId: "c1", reservaLiberada: true});
  assert.equal(db.docs.has(`negocios/${businessId}/clientes/c1`), false);
  assert.equal(db.docs.has(reservationPath), false, "el RUT queda libre");
  db = fresh(); db.docs.get(`negocios/${businessId}/clientes/c1`).estado = "archivado";
  await run(db, "ADMIN", {clienteId: "c1", confirmacion: " Permanente "});
  assert.equal(db.docs.has(`negocios/${businessId}/clientes/c1`), false);

  db = fresh();
  await rejects(run(db, "VENTAS", {clienteId: "c1", confirmacion: "permanente"}), "permission-denied");
  await rejects(run(db, "OWNER", {clienteId: "c1", confirmacion: ""}), "invalid-argument", /permanente/);
  await rejects(run(db, "OWNER", {clienteId: "../x", confirmacion: "permanente"}), "invalid-argument");
  await rejects(run(db, "OWNER", {clienteId: "no-existe", confirmacion: "permanente"}), "not-found");
  db.seed(`negocios/${businessId}/clientes/c2`, {...storedClient, clienteId: "c2", negocioId: "otro"});
  await rejects(run(db, "OWNER", {clienteId: "c2", confirmacion: "permanente"}), "permission-denied");
  assert.ok(db.docs.has(`negocios/${businessId}/clientes/c1`) && db.docs.has(reservationPath), "los rechazos no borran nada");

  const blocking = [
    ["cotizaciones/q1", {clienteId: "c1"}, /1 cotización\b/],
    ["cotizaciones/q2", {cliente: {clienteId: "c1"}}, /1 cotización\b/],
    ["cotizaciones/q3", {clientId: "c1"}, /1 cotización\b/],
    ["cotizaciones/q4", {cliente: {clientId: "c1"}}, /1 cotización\b/],
    ["ventas/v1", {clienteId: "c1"}, /1 venta\b/],
    ["ventas/v2", {clienteSnapshot: {clienteId: "c1"}}, /1 venta\b/],
    ["trabajos/t1", {clienteId: "c1"}, /1 trabajo\b/],
    ["trabajos/t2", {clienteSnapshot: {clienteId: "c1"}}, /1 trabajo\b/],
    ["vehiculos/ve1", {clienteId: "c1"}, /1 vehículo\b/],
    ["ordenesTrabajo/ot1", {clienteId: "c1"}, /1 orden de trabajo\b/],
    ["pacientesVeterinarios/p1", {tutorClienteId: "c1"}, /1 paciente veterinario\b/],
    ["citasVeterinarias/ci1", {tutorClienteId: "c1"}, /1 cita veterinaria\b/],
  ];
  for (const [path, data, pattern] of blocking) {
    db = fresh(); db.seed(`negocios/${businessId}/${path}`, {negocioId: businessId, ...data});
    const error = await run(db, "OWNER", {clienteId: "c1", confirmacion: "permanente"}).catch((failure) => failure);
    assert.equal(error.code, "failed-precondition", path);
    assert.match(error.message, pattern, path);
    assert.match(error.message, /Solo se puede archivar/);
    assert.ok(error.details.dependencias.length === 1);
    assert.ok(db.docs.has(`negocios/${businessId}/clientes/c1`) && db.docs.has(reservationPath), `${path}: no se borra nada`);
  }
  db = fresh();
  db.seed(`negocios/${businessId}/cotizaciones/qa`, {clienteId: "c1", cliente: {clienteId: "c1"}});
  db.seed(`negocios/${businessId}/cotizaciones/qb`, {clienteId: "c1"});
  db.seed(`negocios/${businessId}/ventas/va`, {clienteId: "c1"});
  await rejects(run(db, "OWNER", {clienteId: "c1", confirmacion: "permanente"}), "failed-precondition", /2 cotizaciones, 1 venta\./);
  db = fresh(); db.seed("negocios/negocio-b/ventas/va", {clienteId: "c1"});
  await run(db, "OWNER", {clienteId: "c1", confirmacion: "permanente"});
  assert.equal(db.docs.has(`negocios/${businessId}/clientes/c1`), false, "un documento de otro negocio no bloquea");
  console.log("OK eliminación: solo OWNER/ADMIN, palabra «permanente», bloqueo por historial en 7 colecciones, libera el RUT y no toca otros negocios");
}

console.log("CLIENT_MODEL_SMOKE_OK");
