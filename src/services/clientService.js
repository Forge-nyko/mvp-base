import { collection, getDocs, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { assertClientWriteAllowed } from "../config/firebaseEnvironment.mjs";
import {
  CLIENT_DELETE_CONFIRMATION_WORD,
  adaptStoredClient,
  buildClientMutationPayload,
  isClientDeleteConfirmed,
} from "../domain/clientModel.mjs";
import { db, getFirebaseFunctions } from "../firebase/firebaseConfig";
import { clientsCollectionPath } from "../firebase/firestorePaths";

const functions = getFirebaseFunctions("us-central1");

function requireBusinessId(businessId) {
  if (typeof businessId !== "string" || !businessId.trim()) {
    throw new Error("Selecciona un negocio activo.");
  }
  return businessId.trim();
}

function requireClienteId(clienteId) {
  if (typeof clienteId !== "string" || !clienteId.trim()) {
    throw new Error("Selecciona un cliente válido.");
  }
  return clienteId.trim();
}

function callableErrorCode(error) {
  return String(error?.code || "").replace(/^functions\//, "");
}

export function getClientErrorMessage(error) {
  const code = callableErrorCode(error);
  const serverMessage = String(error?.message || "").trim();

  if (code === "unauthenticated") return "Debes iniciar sesión nuevamente.";
  if (code === "permission-denied") {
    if (serverMessage && !/missing|insufficient/i.test(serverMessage)) {
      return serverMessage;
    }
    return "Tu membresía no permite acceder a los clientes de este negocio.";
  }
  if (code === "not-found") return "El cliente ya no existe.";
  if (code === "already-exists") {
    return serverMessage || "Ya existe un cliente con esta identificación fiscal en el negocio.";
  }
  if (code === "invalid-argument" || code === "failed-precondition") {
    return serverMessage || "Los datos del cliente no son válidos.";
  }
  if (["cancelled", "deadline-exceeded", "unavailable"].includes(code)) {
    return "No pudimos conectar con el servicio. Intenta nuevamente.";
  }
  if (!code && serverMessage) return serverMessage;
  return "No pudimos completar la operación con clientes.";
}

export async function listarClientes(businessId) {
  const normalizedBusinessId = requireBusinessId(businessId);
  const reference = collection(
    db,
    ...clientsCollectionPath(normalizedBusinessId)
  );
  const snapshot = await getDocs(
    query(reference, where("negocioId", "==", normalizedBusinessId))
  );

  return snapshot.docs
    .map((clientDoc) =>
      adaptStoredClient({...clientDoc.data(), id: clientDoc.id})
    )
    .sort((left, right) =>
      left.nombreRazonSocial.localeCompare(
        right.nombreRazonSocial,
        "es-CL",
        {sensitivity: "base"}
      )
    );
}

export async function crearCliente(businessId, raw) {
  assertClientWriteAllowed("crear clientes");
  const callable = httpsCallable(functions, "crearCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    cliente: buildClientMutationPayload(raw),
  });
  return adaptStoredClient(response.data.cliente);
}

export async function actualizarCliente(businessId, clienteId, raw) {
  assertClientWriteAllowed("editar clientes");
  const callable = httpsCallable(functions, "actualizarCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    clienteId: requireClienteId(clienteId),
    cliente: buildClientMutationPayload(raw),
  });
  return adaptStoredClient(response.data.cliente);
}

export async function archivarCliente(businessId, clienteId) {
  assertClientWriteAllowed("archivar clientes");
  const callable = httpsCallable(functions, "archivarCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    clienteId: requireClienteId(clienteId),
  });
  return response.data;
}

// Historial de la ficha: cantidades y los más recientes de cotizaciones, ventas y trabajos, más una cantidad
// de otros registros (módulos según el rubro). Lo resuelve el servidor porque el rol puede no leer todas esas colecciones.
export async function obtenerHistorialCliente(businessId, clienteId) {
  const callable = httpsCallable(functions, "obtenerHistorialCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    clienteId: requireClienteId(clienteId),
  });
  return response.data;
}

// Eliminación permanente: aquí se valida que se escribió el nombre del cliente. La Function sigue exigiendo su
// palabra de protocolo (CLIENT_DELETE_CONFIRMATION_WORD), que enviamos nosotros; además rechaza si el cliente
// tiene historial (se ha usado en algún documento o registro).
export async function eliminarCliente(businessId, clienteId, nombreEscrito, nombreCliente) {
  assertClientWriteAllowed("eliminar clientes");
  if (!isClientDeleteConfirmed(nombreEscrito, nombreCliente)) {
    throw new Error("Escribe el nombre exacto del cliente para confirmar la eliminación.");
  }
  const callable = httpsCallable(functions, "eliminarCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    clienteId: requireClienteId(clienteId),
    confirmacion: CLIENT_DELETE_CONFIRMATION_WORD,
  });
  return response.data;
}

export async function reactivarCliente(businessId, clienteId) {
  assertClientWriteAllowed("reactivar clientes");
  const callable = httpsCallable(functions, "reactivarCliente");
  const response = await callable({
    businessId: requireBusinessId(businessId),
    clienteId: requireClienteId(clienteId),
  });
  return response.data;
}
