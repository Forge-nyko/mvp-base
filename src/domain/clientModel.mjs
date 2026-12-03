import {
  adaptStoredFiscalIdentifier,
  buildFiscalIdentifier,
  formatChileanRut,
  getFiscalIdentifierLabel,
  isValidChileanRut,
  isValidFiscalIdentifier,
  normalizeChileanRut,
  normalizeCountryCode,
} from "./fiscalIdentifier.mjs";
import {getRutCheckDigitMessage, matchesSearchOrRut} from "./rut.mjs";
import {getClientFiscalCopy} from "./countryFormCopy.mjs";
import {
  MAX_CONTACT_PHONE_LENGTH,
  getContactPhoneError,
  normalizeContactPhone,
} from "./contactFormatting.mjs";

export const CLIENT_MODEL_VERSION = 2;
export {formatChileanRut, isValidChileanRut, normalizeChileanRut};

export const CLIENT_TYPES = Object.freeze(["persona", "empresa"]);
export const CLIENT_STATUSES = Object.freeze(["activo", "archivado"]);

// Eliminación permanente (SPEC 001, enmienda 2026-12-01): solo OWNER y ADMIN, y solo un cliente sin historial.
// Esto solo orienta la interfaz: la autoridad real es la Function eliminarCliente.
// En la interfaz la persona escribe el nombre exacto del cliente (isClientDeleteConfirmed). La palabra
// «permanente» ya no se le pide: es solo el protocolo con la Function eliminarCliente, que la sigue exigiendo.
export const CLIENT_DELETE_CONFIRMATION_WORD = "permanente";
const CLIENT_DELETE_ROLES = new Set(["OWNER", "ADMIN"]);

export function canDeleteClients(role) {
  return CLIENT_DELETE_ROLES.has(String(role || "").toUpperCase());
}

// Coincide con el nombre del cliente ignorando mayúsculas y espacios en los extremos. Sin nombre no hay
// confirmación posible.
export function isClientDeleteConfirmed(value, clientName) {
  const expected = String(clientName ?? "").trim().toLowerCase();
  if (!expected) return false;
  return String(value ?? "").trim().toLowerCase() === expected;
}

// Historial de la ficha (Function obtenerHistorialCliente). Solo presentación: lo que bloquea el borrado
// lo decide el servidor. "50 o más" cuando la búsqueda llegó al tope.
export function formatClientHistoryCount(group) {
  const count = Math.max(0, Number(group?.cantidad) || 0);
  if (count === 0) return "Ninguna";
  return group?.limitado ? `${count} o más` : String(count);
}

// Registros de módulos que dependen del rubro (los que devuelve obtenerHistorialCliente en `otros`): se suman y se
// muestran con una etiqueta genérica, sin nombrar el módulo. "3 otros registros", "1 otro registro", "50 o más otros registros".
export const CLIENT_OTHER_HISTORY_LABEL = "Otros registros";
export function describeClientOtherHistory(others) {
  const used = (Array.isArray(others) ? others : []).filter((entry) => Number(entry?.cantidad) > 0);
  if (used.length === 0) return "";
  const count = used.reduce((sum, entry) => sum + Number(entry.cantidad), 0);
  if (used.some((entry) => entry.limitado)) return `${count} o más otros registros`;
  return `${count} ${count === 1 ? "otro registro" : "otros registros"}`;
}

// Tipos de registro donde el cliente aparece de verdad (cantidad > 0), en minúscula y en orden fijo: ["cotizaciones",
// "ventas", "otros registros"]. Alimenta el motivo de "no se puede eliminar" de la ficha.
export function listClientHistoryTypes(history) {
  const types = ["cotizaciones", "ventas", "trabajos"].filter((key) => Number(history?.[key]?.cantidad) > 0);
  if (describeClientOtherHistory(history?.otros)) types.push(CLIENT_OTHER_HISTORY_LABEL.toLowerCase());
  return types;
}

// "a", "a y b", "a, b y c".
export function joinClientHistoryTypes(types) {
  if (types.length <= 1) return types.join("");
  return `${types.slice(0, -1).join(", ")} y ${types[types.length - 1]}`;
}

const CLIENT_TYPE_SET = new Set(CLIENT_TYPES);
const CLIENT_STATUS_SET = new Set(CLIENT_STATUSES);
const CLIENT_TEXT_FIELDS = Object.freeze({
  tipoCliente: {maxLength: 20, label: "tipo de cliente"},
  rut: {maxLength: 20, label: "RUT"},
  nombreRazonSocial: {maxLength: 240, label: "nombre o razón social"},
  giro: {maxLength: 240, label: "giro"},
  email: {maxLength: 240, label: "correo"},
  telefono: {maxLength: MAX_CONTACT_PHONE_LENGTH, label: "teléfono"},
  direccion: {maxLength: 300, label: "dirección"},
  regionCodigo: {maxLength: 20, label: "código de región"},
  regionNombre: {maxLength: 160, label: "región"},
  comunaCodigo: {maxLength: 20, label: "código de comuna"},
  comunaNombre: {maxLength: 160, label: "comuna"},
  personaContacto: {maxLength: 200, label: "persona de contacto"},
  notas: {maxLength: 4000, label: "notas"},
});

export function normalizeClientText(
  value,
  maxLength = 240,
  fieldLabel = "texto"
) {
  if (value == null || value === "") return "";
  if (typeof value !== "string") {
    const error = new Error(`El campo ${fieldLabel} debe ser texto.`);
    error.code = "client/invalid-data";
    throw error;
  }
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length > maxLength) {
    const error = new Error(
      `El campo ${fieldLabel} no puede superar ${maxLength} caracteres.`
    );
    error.code = "client/invalid-data";
    throw error;
  }
  return normalized;
}

export function getClientRutKey(value) {
  const normalized = normalizeChileanRut(value);
  return isValidChileanRut(normalized) ? normalized.replace("-", "") : "";
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function getClientFieldErrors(raw = {}, countryCode = raw?.paisCodigo || "CL") {
  const errors = {};
  const normalized = {};

  Object.entries(CLIENT_TEXT_FIELDS).forEach(
    ([field, {maxLength, label}]) => {
      try {
        normalized[field] = normalizeClientText(
          raw?.[field],
          maxLength,
          label
        );
      } catch (error) {
        errors[field] = error.message;
        normalized[field] = "";
      }
    }
  );

  const tipoCliente = normalized.tipoCliente.toLowerCase();
  const country = normalizeCountryCode(countryCode);
  const fiscalValue = raw?.identificadorFiscalValor || normalized.rut;
  const nombreRazonSocial = normalized.nombreRazonSocial;
  const email = normalized.email.toLowerCase();

  if (!errors.tipoCliente && !CLIENT_TYPE_SET.has(tipoCliente)) {
    errors.tipoCliente = "Selecciona si el cliente es persona o empresa.";
  }
  if (!errors.rut && !fiscalValue) {
    errors.rut = `Ingresa el ${getClientFiscalCopy(country, tipoCliente).label} del cliente.`;
  } else if (!errors.rut && !isValidFiscalIdentifier(country, fiscalValue)) {
    // RUT completo con dígito verificador incorrecto: mensaje específico; si está incompleto, el genérico.
    errors.rut = (country === "CL" && getRutCheckDigitMessage(fiscalValue)) ||
      `Ingresa un ${getClientFiscalCopy(country, tipoCliente).label} válido.`;
  }
  if (!errors.nombreRazonSocial && !nombreRazonSocial) {
    errors.nombreRazonSocial = tipoCliente === "persona"
      ? "Ingresa el nombre completo."
      : "Ingresa la razón social.";
  }
  if (!errors.email && email && !isValidEmail(email)) {
    errors.email = "Ingresa un correo válido.";
  }
  if (!errors.telefono) {
    const phoneError = getContactPhoneError(normalized.telefono, country);
    if (phoneError) errors.telefono = phoneError;
  }

  return errors;
}

export function normalizeClientInput(raw = {}, countryCode = raw?.paisCodigo || "CL") {
  const country = normalizeCountryCode(countryCode);
  const errors = getClientFieldErrors(raw, country);
  if (Object.keys(errors).length > 0) {
    const error = new Error(Object.values(errors)[0]);
    error.code = "client/invalid-data";
    error.fieldErrors = errors;
    throw error;
  }

  const fiscalValue = normalizeClientText(raw.identificadorFiscalValor || raw.rut, 80, getFiscalIdentifierLabel(country));
  const fiscal = buildFiscalIdentifier(country, fiscalValue);
  const normalizedType = normalizeClientText(
    raw.tipoCliente,
    20,
    "tipo de cliente"
  ).toLowerCase();
  return {
    modeloClienteVersion: CLIENT_MODEL_VERSION,
    tipoCliente: normalizedType,
    ...fiscal,
    rut: fiscal.identificadorFiscalValor,
    rutNormalizado: country === "CL" ? normalizeChileanRut(fiscal.identificadorFiscalNormalizado) : "",
    nombreRazonSocial: normalizeClientText(
      raw.nombreRazonSocial,
      240,
      "nombre o razón social"
    ),
    giro: normalizedType === "empresa"
      ? normalizeClientText(raw.giro, 240, "giro")
      : "",
    email: normalizeClientText(raw.email, 240, "correo").toLowerCase(),
    telefono: normalizeContactPhone(raw.telefono, country),
    direccion: normalizeClientText(raw.direccion, 300, "dirección"),
    regionCodigo: normalizeClientText(
      raw.regionCodigo,
      20,
      "código de región"
    ),
    regionNombre: normalizeClientText(raw.regionNombre, 160, "región"),
    comunaCodigo: normalizeClientText(
      raw.comunaCodigo,
      20,
      "código de comuna"
    ),
    comunaNombre: normalizeClientText(raw.comunaNombre, 160, "comuna"),
    personaContacto: normalizedType === "empresa"
      ? normalizeClientText(raw.personaContacto, 200, "persona de contacto")
      : "",
    notas: normalizeClientText(raw.notas, 4000, "notas"),
  };
}

export function buildClientMutationPayload(raw = {}, countryCode = raw?.paisCodigo || "CL") {
  const normalized = normalizeClientInput(raw, countryCode);
  return {
    tipoCliente: normalized.tipoCliente,
    paisCodigo: normalized.paisCodigo,
    identificadorFiscalTipo: normalized.identificadorFiscalTipo,
    identificadorFiscalValor: normalized.identificadorFiscalValor,
    nombreRazonSocial: normalized.nombreRazonSocial,
    giro: normalized.giro,
    email: normalized.email,
    telefono: normalized.telefono,
    direccion: normalized.direccion,
    regionCodigo: normalized.regionCodigo,
    regionNombre: normalized.regionNombre,
    comunaCodigo: normalized.comunaCodigo,
    comunaNombre: normalized.comunaNombre,
    personaContacto: normalized.personaContacto,
    notas: normalized.notas,
  };
}

export function adaptStoredClient(raw = {}) {
  const { clientId: legacyClientId, ...stored } = raw;
  const fiscal = adaptStoredFiscalIdentifier(raw);
  const clienteId = normalizeClientText(
    raw.clienteId || raw.id || legacyClientId,
    160
  );
  const status = normalizeClientText(raw.estado, 20).toLowerCase();
  return {
    ...stored,
    ...normalizeClientInput({...raw, rut: fiscal.identificadorFiscalValor}, fiscal.paisCodigo),
    ...fiscal,
    clienteId,
    estado: CLIENT_STATUS_SET.has(status) ? status : "activo",
  };
}

// Nombre, correo y teléfono se buscan como texto; el RUT se suma con coincidencia tolerante (sin importar
// puntos, guion ni cómo esté guardado). Ver rut.mjs.
export function matchesClientSearch(client, search) {
  const fiscalValues = [
    client?.identificadorFiscalValor,
    client?.rut,
    client?.identificadorFiscalNormalizado,
    client?.rutNormalizado,
  ];
  return matchesSearchOrRut(
    search,
    [client?.nombreRazonSocial, client?.email, client?.telefono, ...fiscalValues],
    fiscalValues
  );
}

export function filterSelectableClients(clients, businessId, search = "") {
  if (!Array.isArray(clients) || typeof businessId !== "string") return [];
  const normalizedBusinessId = businessId.trim();
  if (!normalizedBusinessId) return [];
  return clients.filter(
    (client) =>
      client?.negocioId === normalizedBusinessId &&
      client?.estado === "activo" &&
      matchesClientSearch(client, search)
  );
}
