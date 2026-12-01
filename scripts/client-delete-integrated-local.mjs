// Eliminación permanente de clientes (callable eliminarCliente) contra los
// emuladores de Auth, Firestore y Functions. Nunca usa producción.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {deleteApp, initializeApp} from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getFirestore,
  terminate,
} from "firebase/firestore";
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from "firebase/functions";
import {getClientRutKey} from "../src/domain/clientModel.mjs";

const PROJECT_ID = "tesis-inventario-ia";
const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const WORD = "permanente";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.GCLOUD_PROJECT ||= PROJECT_ID;
const requireFromFunctions = createRequire(
  new URL("../functions/package.json", import.meta.url)
);
const {
  deleteApp: deleteAdminApp,
  initializeApp: initializeAdminApp,
} = requireFromFunctions("firebase-admin/app");
const {getFirestore: getAdminFirestore} = requireFromFunctions(
  "firebase-admin/firestore"
);

function createClient(name) {
  const app = initializeApp({
    apiKey: "demo-key",
    authDomain: `${PROJECT_ID}.firebaseapp.com`,
    projectId: PROJECT_ID,
    appId: `client-delete-${name}-${RUN_ID}`,
  }, `client-delete-${name}-${RUN_ID}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, "us-central1");
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings: true});
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  return {app, auth, db, functions};
}

async function authenticate(client, label) {
  const credential = await createUserWithEmailAndPassword(
    client.auth,
    `client-delete-${label}-${RUN_ID}@example.test`,
    `ClientDelete-${RUN_ID}-Pass!`
  );
  client.uid = credential.user.uid;
  return client;
}

const call = (client, name) => httpsCallable(client.functions, name);

async function expectCallableError(label, operation, expected, messagePattern) {
  try {
    await operation();
  } catch (error) {
    const code = String(error?.code || "");
    assert.ok(expected.some((item) => code.includes(item)), `${label}: código inesperado ${code} (${error?.message})`);
    if (messagePattern) assert.match(String(error?.message || ""), messagePattern, label);
    console.log(`OK rechazo: ${label}`);
    return error;
  }
  throw new Error(`Se esperaba rechazo: ${label}`);
}

// Un RUT chileno válido distinto por llamada (DV módulo 11).
let rutCounter = 0;
function nextRut() {
  rutCounter += 1;
  const body = String(30000000 + Number(RUN_ID.replace(/\D/g, "").slice(-5)) * 20 + rutCounter);
  let sum = 0;
  let factor = 2;
  for (const digit of body.split("").reverse()) {
    sum += Number(digit) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const remainder = 11 - (sum % 11);
  const dv = remainder === 11 ? "0" : remainder === 10 ? "K" : String(remainder);
  return `${body}-${dv}`;
}

function clientPayload(nombre, rut) {
  return {
    tipoCliente: "empresa",
    rut,
    nombreRazonSocial: nombre,
    giro: "Ingeniería y consultoría técnica",
    email: `${nombre.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@example.test`,
    telefono: "+56 9 1234 5678",
    direccion: "Av. Principal 123",
    regionCodigo: "13",
    regionNombre: "Metropolitana de Santiago",
    comunaCodigo: "13101",
    comunaNombre: "Santiago",
    personaContacto: "Contacto de prueba",
    notas: "Creado por smoke de eliminación",
  };
}

const owner = await authenticate(createClient("owner"), "owner");
const admin = await authenticate(createClient("admin"), "admin");
const ventas = await authenticate(createClient("ventas"), "ventas");
const member = await authenticate(createClient("member"), "member");
const outsider = await authenticate(createClient("outsider"), "outsider");
const clients = [owner, admin, ventas, member, outsider];
const adminApp = initializeAdminApp({projectId: PROJECT_ID}, `client-delete-admin-${RUN_ID}`);
const adminDb = getAdminFirestore(adminApp);

try {
  const businessId = (await call(owner, "createFirstBusiness")({
    nombreComercial: "Negocio eliminar clientes",
    rubroCodigo: "INGENIERIA_CONSULTORIA",
    regionCodigo: "13",
    requestId: `business-main-${RUN_ID}`,
  })).data.business.id;
  const otherBusinessId = (await call(outsider, "createFirstBusiness")({
    nombreComercial: "Negocio eliminar clientes externo",
    rubroCodigo: "INGENIERIA_CONSULTORIA",
    regionCodigo: "13",
    requestId: `business-other-${RUN_ID}`,
  })).data.business.id;

  const fiscal = {identificadorFiscalTipo: "RUT", identificadorFiscalValor: "76.100.100-1"};
  const otherFiscal = {identificadorFiscalTipo: "RUT", identificadorFiscalValor: "76.900.900-9"};
  await Promise.all([
    adminDb.doc(`negocios/${businessId}`).set({...fiscal, verificacionEmpresa: {estado: "VERIFICADA", ...fiscal}}, {merge: true}),
    adminDb.doc(`negocios/${otherBusinessId}`).set({...otherFiscal, verificacionEmpresa: {estado: "VERIFICADA", ...otherFiscal}}, {merge: true}),
    ...[[admin, "ADMIN"], [ventas, "VENTAS"], [member, "MEMBER"]].map(([client, rol]) =>
      adminDb.doc(`membresias/${businessId}__${client.uid}`).set({
        negocioId: businessId, uid: client.uid, rol, estado: "activo",
      })
    ),
  ]);

  const clientPath = (id) => `negocios/${businessId}/clientes/${id}`;
  const reservationPath = (rut) => `negocios/${businessId}/clientRutKeys/${getClientRutKey(rut)}`;
  const exists = async (path) => (await adminDb.doc(path).get()).exists;
  const createClientDoc = async (name, caller = owner, rut = nextRut()) => {
    const response = await call(caller, "crearCliente")({businessId, cliente: clientPayload(name, rut)});
    return {clienteId: response.data.cliente.clienteId, rut};
  };
  const remove = (caller, clienteId, confirmacion = WORD, targetBusiness = businessId) =>
    call(caller, "eliminarCliente")({businessId: targetBusiness, clienteId, confirmacion});

  // 1. Borrado sin historial: OWNER, cliente activo. Devuelve {clienteId, reservaLiberada}.
  const first = await createClientDoc("Cliente Sin Historial");
  assert.ok(await exists(reservationPath(first.rut)));
  const deletion = await remove(owner, first.clienteId);
  assert.deepEqual(deletion.data, {clienteId: first.clienteId, reservaLiberada: true});
  assert.equal(await exists(clientPath(first.clienteId)), false);
  assert.equal(await exists(reservationPath(first.rut)), false);
  console.log("OK borrado: OWNER elimina un cliente activo sin historial y libera la reserva del RUT");

  // 2. RUT liberado y reutilizable.
  const reused = await createClientDoc("Cliente Mismo RUT", owner, first.rut);
  assert.notEqual(reused.clienteId, first.clienteId);
  assert.ok(await exists(reservationPath(first.rut)));
  console.log("OK RUT: queda libre y se puede registrar de nuevo");

  // 3. ADMIN elimina un cliente archivado.
  const archived = await createClientDoc("Cliente Archivado");
  await call(admin, "archivarCliente")({businessId, clienteId: archived.clienteId});
  assert.equal((await adminDb.doc(clientPath(archived.clienteId)).get()).data().estado, "archivado");
  await remove(admin, archived.clienteId);
  assert.equal(await exists(clientPath(archived.clienteId)), false);
  assert.equal(await exists(reservationPath(archived.rut)), false);
  console.log("OK borrado: ADMIN elimina un cliente archivado");

  // 4. Roles y entradas inválidas: nada se borra.
  const guarded = await createClientDoc("Cliente Protegido");
  const intact = async (label) => {
    assert.ok(await exists(clientPath(guarded.clienteId)), `${label}: el cliente debe seguir existiendo`);
    assert.ok(await exists(reservationPath(guarded.rut)), `${label}: la reserva debe seguir existiendo`);
  };
  await expectCallableError("VENTAS puede crear y archivar pero no eliminar", () => remove(ventas, guarded.clienteId), ["permission-denied"]);
  await expectCallableError("MEMBER no puede eliminar", () => remove(member, guarded.clienteId), ["permission-denied"]);
  await expectCallableError("usuario de otro negocio no puede eliminar", () => remove(outsider, guarded.clienteId), ["permission-denied"]);
  await expectCallableError("sin palabra de confirmación", () => remove(owner, guarded.clienteId, ""), ["invalid-argument"], /permanente/);
  await expectCallableError("palabra de confirmación incorrecta", () => remove(owner, guarded.clienteId, "borrar"), ["invalid-argument"], /permanente/);
  await expectCallableError("id de cliente inválido", () => remove(owner, "../x"), ["invalid-argument"]);
  await expectCallableError("cliente inexistente", () => remove(owner, `no-existe-${RUN_ID}`), ["not-found"]);
  await expectCallableError(
    "el dueño de otro negocio no alcanza un cliente ajeno",
    () => remove(outsider, guarded.clienteId, WORD, otherBusinessId),
    ["not-found"]
  );
  await intact("tras rechazos");
  await expectCallableError("eliminación directa con el SDK cliente", () => deleteDoc(doc(owner.db, clientPath(guarded.clienteId))), ["permission-denied"]);
  await intact("tras rechazos de rol y SDK");
  console.log("OK seguridad: rol, palabra de confirmación, negocio ajeno y SDK cliente no borran nada");

  // 5. Rechazo por cada tipo de historial, con cantidades. Al quitar la dependencia el borrado procede.
  const dependencyCases = [
    {label: "cotización por clienteId", seed: (id) => [[`cotizaciones/q-direct-${id}`, {negocioId: businessId, clienteId: id}]], message: /1 cotización\b/},
    {label: "cotización solo con cliente.clienteId", seed: (id) => [[`cotizaciones/q-snap-${id}`, {negocioId: businessId, cliente: {clienteId: id}}]], message: /1 cotización\b/},
    {label: "cotización legacy con clientId", seed: (id) => [[`cotizaciones/q-legacy-${id}`, {negocioId: businessId, clientId: id}]], message: /1 cotización\b/},
    {label: "cotización legacy con cliente.clientId", seed: (id) => [[`cotizaciones/q-legacy2-${id}`, {negocioId: businessId, cliente: {clientId: id}}]], message: /1 cotización\b/},
    {label: "venta por clienteId", seed: (id) => [[`ventas/v-direct-${id}`, {negocioId: businessId, clienteId: id}]], message: /1 venta\b/},
    {label: "venta solo con clienteSnapshot", seed: (id) => [[`ventas/v-snap-${id}`, {negocioId: businessId, clienteSnapshot: {clienteId: id}}]], message: /1 venta\b/},
    {label: "trabajo por clienteId", seed: (id) => [[`trabajos/t-direct-${id}`, {negocioId: businessId, clienteId: id}]], message: /1 trabajo\b/},
    {label: "trabajo solo con clienteSnapshot", seed: (id) => [[`trabajos/t-snap-${id}`, {negocioId: businessId, clienteSnapshot: {clienteId: id}}]], message: /1 trabajo\b/},
    {label: "vehículo de Taller", seed: (id) => [[`vehiculos/veh-${id}`, {negocioId: businessId, clienteId: id}]], message: /1 vehículo\b/},
    {label: "orden de trabajo de Taller", seed: (id) => [[`ordenesTrabajo/ot-${id}`, {negocioId: businessId, clienteId: id}]], message: /1 orden de trabajo\b/},
    {label: "paciente veterinario (tutor)", seed: (id) => [[`pacientesVeterinarios/pac-${id}`, {negocioId: businessId, tutorClienteId: id}]], message: /1 paciente veterinario\b/},
    {label: "cita veterinaria (tutor)", seed: (id) => [[`citasVeterinarias/cita-${id}`, {negocioId: businessId, tutorClienteId: id}]], message: /1 cita veterinaria\b/},
    {
      label: "varias cotizaciones (sin duplicar un documento con varios campos)",
      seed: (id) => [
        [`cotizaciones/qa-${id}`, {negocioId: businessId, clienteId: id, cliente: {clienteId: id}}],
        [`cotizaciones/qb-${id}`, {negocioId: businessId, clienteId: id}],
        [`cotizaciones/qc-${id}`, {negocioId: businessId, cliente: {clienteId: id}}],
      ],
      message: /3 cotizaciones/,
    },
    {
      label: "varios tipos a la vez",
      seed: (id) => [
        [`cotizaciones/qm-${id}`, {negocioId: businessId, clienteId: id}],
        [`ventas/vm-${id}`, {negocioId: businessId, clienteId: id}],
      ],
      message: /1 cotización, 1 venta\./,
    },
  ];
  for (const [index, scenario] of dependencyCases.entries()) {
    const target = await createClientDoc(`Cliente Dependencia ${index}`);
    const seeded = scenario.seed(target.clienteId);
    await Promise.all(seeded.map(([path, data]) => adminDb.doc(`negocios/${businessId}/${path}`).set(data)));
    const error = await expectCallableError(
      `con ${scenario.label}`,
      () => remove(index % 2 === 0 ? owner : admin, target.clienteId),
      ["failed-precondition"],
      scenario.message
    );
    assert.match(String(error.message), /Solo se puede archivar/);
    assert.ok(Array.isArray(error.details?.dependencias) && error.details.dependencias.length >= 1, "el rechazo informa las dependencias");
    assert.ok(await exists(clientPath(target.clienteId)), "el cliente sigue existiendo");
    assert.ok(await exists(reservationPath(target.rut)), "la reserva sigue ocupada");
    await Promise.all(seeded.map(([path]) => adminDb.doc(`negocios/${businessId}/${path}`).delete()));
    await remove(owner, target.clienteId);
    assert.equal(await exists(clientPath(target.clienteId)), false);
    assert.equal(await exists(reservationPath(target.rut)), false);
  }
  console.log("OK historial: cada tipo bloquea con su cantidad y, al quitarlo, el borrado procede");

  // Un cliente archivado con historial tampoco se elimina: solo se archiva.
  const archivedUsed = await createClientDoc("Cliente Archivado Con Historial");
  await adminDb.doc(`negocios/${businessId}/ventas/v-arch-${RUN_ID}`).set({negocioId: businessId, clienteId: archivedUsed.clienteId});
  await call(owner, "archivarCliente")({businessId, clienteId: archivedUsed.clienteId});
  await expectCallableError("archivado con historial", () => remove(owner, archivedUsed.clienteId), ["failed-precondition"], /1 venta\b/);
  assert.ok(await exists(clientPath(archivedUsed.clienteId)));
  console.log("OK historial: un cliente archivado con historial tampoco se elimina");

  // Otro negocio con un documento que apunta a un id igual no bloquea (aislamiento).
  const isolated = await createClientDoc("Cliente Aislado");
  await adminDb.doc(`negocios/${otherBusinessId}/ventas/v-ajena-${RUN_ID}`).set({negocioId: otherBusinessId, clienteId: isolated.clienteId});
  await remove(owner, isolated.clienteId);
  assert.equal(await exists(clientPath(isolated.clienteId)), false);
  console.log("OK multiempresa: documentos de otro negocio no bloquean ni se tocan");

  // Historial de la ficha (obtenerHistorialCliente): coincide con lo que el borrado acepta y respeta el rol.
  const historyOf = (caller, clienteId, targetBusiness = businessId) =>
    call(caller, "obtenerHistorialCliente")({businessId: targetBusiness, clienteId});
  const clean = await createClientDoc("Cliente Historial Limpio");
  const cleanHistory = (await historyOf(owner, clean.clienteId)).data;
  assert.equal(cleanHistory.puedeEliminar, true);
  assert.equal(cleanHistory.total, 0);
  assert.deepEqual(cleanHistory.otros, []);
  const used = await createClientDoc("Cliente Historial Usado");
  await Promise.all([
    adminDb.doc(`negocios/${businessId}/cotizaciones/hq-${RUN_ID}`).set({negocioId: businessId, clienteId: used.clienteId, numero: "COT-H1", estado: "emitida", creadoEn: 2}),
    adminDb.doc(`negocios/${businessId}/ventas/hv-${RUN_ID}`).set({negocioId: businessId, clienteSnapshot: {clienteId: used.clienteId}, numero: "VTA-H1", estado: "confirmada", creadoEn: 1}),
    adminDb.doc(`negocios/${businessId}/trabajos/ht-${RUN_ID}`).set({negocioId: businessId, clienteId: used.clienteId, numero: "TRB-H1", titulo: "Trabajo", estado: "pendiente", creadoEn: 1}),
    adminDb.doc(`negocios/${businessId}/vehiculos/hveh-${RUN_ID}`).set({negocioId: businessId, clienteId: used.clienteId}),
  ]);
  const usedHistory = (await historyOf(admin, used.clienteId)).data;
  assert.equal(usedHistory.puedeEliminar, false);
  assert.equal(usedHistory.cotizaciones.cantidad, 1);
  assert.equal(usedHistory.cotizaciones.recientes[0].numero, "COT-H1");
  assert.equal(usedHistory.ventas.cantidad, 1);
  assert.equal(usedHistory.trabajos.cantidad, 1);
  assert.deepEqual(usedHistory.otros.map((entry) => [entry.coleccion, entry.cantidad]), [["vehiculos", 1]]);
  const salesView = (await historyOf(ventas, used.clienteId)).data;
  assert.equal(salesView.cotizaciones.puedeAbrir, true);
  assert.equal(salesView.trabajos.puedeAbrir, false);
  assert.deepEqual(salesView.trabajos.recientes, []);
  assert.equal(salesView.trabajos.cantidad, 1, "la cantidad cuenta aunque el rol no abra Trabajos");
  await expectCallableError("historial: un usuario de otro negocio no lo consulta", () => historyOf(outsider, used.clienteId), ["permission-denied"]);
  await expectCallableError("historial: cliente inexistente", () => historyOf(owner, `no-existe-${RUN_ID}`), ["not-found"]);
  await expectCallableError("historial: id inválido", () => historyOf(owner, "../x"), ["invalid-argument"]);
  await expectCallableError("el veredicto del historial coincide con el borrado", () => remove(owner, used.clienteId), ["failed-precondition"], /1 cotización, 1 venta, 1 trabajo, 1 vehículo/);
  await remove(owner, clean.clienteId);
  console.log("OK historial: veredicto igual al del borrado, cantidades por tipo y enlaces solo si el rol abre el módulo");

  // 6. Carrera: crear una cotización real mientras se elimina el cliente. Nunca puede quedar una cotización
  // apuntando a un cliente inexistente.
  const ROUNDS = 10;
  const outcomes = {cotizacionGano: 0, borradoGano: 0};
  const quoteFor = (clienteId) => ({
    clienteId,
    estado: "borrador",
    validezDias: 10,
    afectaIva: true,
    proyectoNombre: "Cotización de carrera",
    empresa: {nombreComercial: "Empresa local", rut: "76.100.100-1", validezCotizacionDias: 10},
    items: [{
      lineaId: "linea-1",
      itemId: "inventory-1",
      codigo: "SRV-0001",
      nombre: "Servicio de prueba",
      descripcionComercial: "Servicio de prueba.",
      tipoItem: "servicio",
      unidad: "servicio",
      cantidad: 1,
      precioSugerido: 100000,
      precioUnitarioEditable: 100000,
      descuentoPorcentaje: 0,
      inventarioSnapshot: {
        inventarioId: "inventory-1",
        codigoInterno: "SRV-0001",
        nombre: "Servicio de prueba",
        tipoItem: "servicio",
        areaId: "area-servicios",
        categoriaId: "categoria-fabricacion",
        categoria: "Fabricación",
        unidad: "servicio",
        modeloInventarioVersion: 2,
      },
    }],
    descuento: 0,
    seccionesAlcance: [{id: "servicios", titulo: "Servicios", lineas: ["Servicio."]}],
    condiciones: {formaPago: "50% al inicio", plazoEntrega: "3 días"},
    aceptacion: {habilitada: true, texto: "Acepto."},
  });
  for (let round = 0; round < ROUNDS; round += 1) {
    const target = await createClientDoc(`Cliente Carrera ${round}`);
    const delay = [0, 0, 15, 40, 80][round % 5];
    const quoteCall = () => call(owner, "createQuoteWithNumber")({
      businessId,
      requestId: `race-quote-${RUN_ID}-${round}`,
      quote: quoteFor(target.clienteId),
    });
    const deleteCall = () => remove(round % 2 === 0 ? admin : owner, target.clienteId);
    const [quoteResult, deleteResult] = await Promise.allSettled(
      round % 2 === 0
        ? [quoteCall(), new Promise((resolve) => setTimeout(resolve, delay)).then(deleteCall)]
        : [new Promise((resolve) => setTimeout(resolve, delay)).then(quoteCall), deleteCall()]
    );
    const quotes = await adminDb.collection(`negocios/${businessId}/cotizaciones`).where("clienteId", "==", target.clienteId).get();
    const clientExists = await exists(clientPath(target.clienteId));
    const reservationExists = await exists(reservationPath(target.rut));

    // Invariante: ninguna cotización sin cliente, y cliente y reserva coexisten o desaparecen juntos.
    assert.ok(!(quotes.size > 0 && !clientExists), `ronda ${round}: una cotización quedó apuntando a un cliente inexistente`);
    assert.equal(clientExists, reservationExists, `ronda ${round}: cliente y reserva deben coexistir o desaparecer juntos`);
    assert.ok(quotes.size <= 1, `ronda ${round}: cotización duplicada`);
    if (deleteResult.status === "fulfilled") {
      assert.equal(quoteResult.status, "rejected", `ronda ${round}: se borró el cliente y aun así se creó la cotización`);
      assert.equal(quotes.size, 0);
      outcomes.borradoGano += 1;
    } else {
      assert.equal(quoteResult.status, "fulfilled", `ronda ${round}: ni se creó la cotización ni se borró el cliente`);
      assert.match(String(deleteResult.reason?.code || ""), /failed-precondition/);
      assert.equal(quotes.size, 1);
      outcomes.cotizacionGano += 1;
    }
  }
  console.log(`OK carrera: ${ROUNDS} rondas sin cotizaciones huérfanas (cotización ganó ${outcomes.cotizacionGano}, borrado ganó ${outcomes.borradoGano})`);

  console.log("CLIENT_DELETE_INTEGRATED_LOCAL_OK");
} finally {
  await Promise.all(clients.map((client) => terminate(client.db)));
  await Promise.all(clients.map((client) => deleteApp(client.app)));
  await deleteAdminApp(adminApp);
}
