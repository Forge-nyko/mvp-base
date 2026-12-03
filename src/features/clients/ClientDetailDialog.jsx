import React, {useCallback, useEffect, useState} from "react";
import {Link} from "react-router-dom";
import ContactLinks from "../../components/contacts/ContactLinks";
import Button from "../../components/ui/Button";
import LoadingState from "../../components/ui/LoadingState";
import ResponsiveDialog from "../../components/ui/ResponsiveDialog";
import StatusBadge from "../../components/ui/StatusBadge";
import {CLIENT_OTHER_HISTORY_LABEL, describeClientOtherHistory, formatClientHistoryCount, joinClientHistoryTypes, listClientHistoryTypes} from "../../domain/clientModel.mjs";
import {getClientFiscalListLabel} from "../../domain/countryFormCopy.mjs";
import {getClientErrorMessage, obtenerHistorialCliente} from "../../services/clientService";

// Ficha de un cliente (como la de Inventario): todos sus datos y su historial. El historial lo calcula la
// Function obtenerHistorialCliente con las mismas colecciones que bloquean eliminarCliente, así que
// "se puede eliminar" aquí coincide con lo que el servidor aceptará. Las acciones del pie reutilizan los
// diálogos de ClientsManager: la ficha se cierra y se abre el que corresponde.

const HISTORY_GROUPS = Object.freeze([
  {key: "cotizaciones", label: "Cotizaciones", linkTo: (entry) => ({pathname: "/cotizaciones", state: {openQuoteId: entry.id}})},
  {key: "ventas", label: "Ventas", linkTo: (entry) => ({pathname: `/ventas/${entry.id}`})},
  {key: "trabajos", label: "Trabajos", linkTo: (entry) => ({pathname: "/trabajos", state: {openWorkId: entry.id}})},
]);

function humanizeStatus(value) {
  const text = String(value || "").replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function entryLabel(entry) {
  return [entry.numero || entry.id, entry.titulo, humanizeStatus(entry.estado)].filter(Boolean).join(" · ");
}

function Field({label, children}) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function ClientHistory({history, state, onRetry, canDelete}) {
  if (state.loading) return <LoadingState variant="section" label="Cargando historial..." />;
  if (state.error) {
    return (
      <div className="client-detail__history-error">
        <p className="client-message client-message--error" role="alert">{state.error}</p>
        <Button type="button" variant="secondary" onClick={onRetry}>Reintentar</Button>
      </div>
    );
  }
  if (!history) return null;
  if (history.puedeEliminar) {
    return (
      <p className="client-detail__history-note client-detail__history-note--free">
        Sin historial: este cliente aún no se ha usado en ningún documento ni registro.
        {canDelete
          ? " Se puede eliminar permanentemente."
          : " Se puede eliminar permanentemente (solo Propietario o Administrador)."}
      </p>
    );
  }
  const otherLine = describeClientOtherHistory(history.otros);
  const types = listClientHistoryTypes(history);
  return (
    <>
      <dl className="client-detail__history">
        {HISTORY_GROUPS.filter(({key}) => Number(history[key]?.cantidad) > 0).map(({key, label, linkTo}) => {
          const group = history[key];
          const recents = Array.isArray(group.recientes) ? group.recientes : [];
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                <strong>{formatClientHistoryCount(group)}</strong>
                {recents.length > 0 && (
                  <ul className="client-detail__history-list">
                    {recents.map((entry) => (
                      <li key={entry.id}><Link to={linkTo(entry)}>{entryLabel(entry)}</Link></li>
                    ))}
                  </ul>
                )}
                {recents.length > 0 && group.cantidad > recents.length && (
                  <small>{`Se muestran las ${recents.length} más recientes.`}</small>
                )}
              </dd>
            </div>
          );
        })}
        {otherLine && (
          <div>
            <dt>{CLIENT_OTHER_HISTORY_LABEL}</dt>
            <dd>{otherLine}</dd>
          </div>
        )}
      </dl>
      <p className="client-detail__history-note client-detail__history-note--used">
        {types.length > 0
          ? `Este cliente aparece en ${joinClientHistoryTypes(types)}: no se puede eliminar, solo archivar.`
          : "Este cliente tiene historial: no se puede eliminar, solo archivar."}
      </p>
    </>
  );
}

export default function ClientDetailDialog({
  businessId,
  canDelete,
  canManage,
  client,
  countryCode,
  onArchive,
  onClose,
  onDelete,
  onEdit,
  onReactivate,
}) {
  const [history, setHistory] = useState(null);
  const [state, setState] = useState({loading: true, error: ""});
  const clienteId = client?.clienteId || "";

  const loadHistory = useCallback(async (isCurrent = () => true) => {
    setState({loading: true, error: ""});
    setHistory(null);
    try {
      const result = await obtenerHistorialCliente(businessId, clienteId);
      if (!isCurrent()) return;
      setHistory(result);
      setState({loading: false, error: ""});
    } catch (error) {
      if (!isCurrent()) return;
      setState({loading: false, error: getClientErrorMessage(error)});
    }
  }, [businessId, clienteId]);

  useEffect(() => {
    if (!clienteId) return undefined;
    let current = true;
    loadHistory(() => current);
    return () => { current = false; };
  }, [clienteId, loadHistory]);

  if (!client) return null;
  const fiscalLabel = getClientFiscalListLabel(countryCode);
  const isActive = client.estado === "activo";
  const isCompany = client.tipoCliente !== "persona";
  const location = [client.direccion, client.comunaNombre, client.regionNombre].filter(Boolean).join(", ");
  const deleteBlockedReason = state.loading
    ? "Verificando el historial del cliente."
    : state.error
      ? "No se pudo verificar el historial del cliente. Reintenta."
      : history && !history.puedeEliminar
        ? "Este cliente tiene historial: solo se puede archivar."
        : "";
  // Cada acción cierra la ficha y abre su propio diálogo (o el formulario).
  const run = (action) => () => { onClose(); action(client); };

  return (
    <ResponsiveDialog
      className="client-detail-dialog"
      description={`${isCompany ? "Empresa" : "Persona"} · ${client.identificadorFiscalValor || client.rut}`}
      eyebrow="Clientes"
      footer={(
        <>
          <Button type="button" variant="secondary" onClick={onClose}>Cerrar</Button>
          {canManage && isActive && <Button type="button" variant="secondary" onClick={run(onEdit)}>Editar</Button>}
          {canManage && (isActive
            ? <Button type="button" variant="secondary" onClick={run(onArchive)}>Archivar</Button>
            : <Button type="button" variant="secondary" onClick={run(onReactivate)}>Reactivar</Button>)}
          {canManage && canDelete && (
            <Button
              type="button"
              variant="danger"
              disabled={Boolean(deleteBlockedReason)}
              title={deleteBlockedReason || "Eliminar permanentemente"}
              onClick={run(onDelete)}
            >
              Eliminar permanentemente
            </Button>
          )}
        </>
      )}
      onClose={onClose}
      open
      size="large"
      title={(
        <span className="client-detail__title">
          {client.nombreRazonSocial}
          <StatusBadge variant={isActive ? "success" : "neutral"}>{isActive ? "Activo" : "Archivado"}</StatusBadge>
        </span>
      )}
    >
      <section className="client-detail__section" aria-labelledby="client-detail-data">
        <h3 id="client-detail-data">Datos del cliente</h3>
        <dl className="client-detail__grid">
          <Field label="Tipo">{isCompany ? "Empresa" : "Persona"}</Field>
          <Field label={fiscalLabel}>{client.identificadorFiscalValor || client.rut || "No informado"}</Field>
          {isCompany && <Field label="Giro">{client.giro || "No informado"}</Field>}
          {isCompany && <Field label="Persona de contacto">{client.personaContacto || "No informada"}</Field>}
        </dl>
      </section>

      <section className="client-detail__section" aria-labelledby="client-detail-contact">
        <h3 id="client-detail-contact">Contacto y ubicación</h3>
        <dl className="client-detail__grid">
          <Field label="Contacto">
            <ContactLinks countryCode={countryCode} email={client.email} name={client.nombreRazonSocial} telefono={client.telefono} />
          </Field>
          <Field label="Ubicación">{location || "Sin ubicación"}</Field>
        </dl>
      </section>

      {client.notas && (
        <section className="client-detail__section" aria-labelledby="client-detail-notes">
          <h3 id="client-detail-notes">Notas</h3>
          <p className="client-detail__notes">{client.notas}</p>
        </section>
      )}

      <section className="client-detail__section" aria-labelledby="client-detail-history">
        <h3 id="client-detail-history">Historial</h3>
        <ClientHistory canDelete={canDelete} history={history} onRetry={() => loadHistory()} state={state} />
      </section>
    </ResponsiveDialog>
  );
}
