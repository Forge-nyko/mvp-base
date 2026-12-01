import React, { useCallback, useEffect, useMemo, useState } from "react";
import {useLocation, useNavigate} from "react-router-dom";
import {
  FilePlus2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  UsersRound,
} from "lucide-react";
import ContactLinks from "../../components/contacts/ContactLinks";
import AppIcon from "../../components/ui/AppIcon";
import Button from "../../components/ui/Button";
import EmptyState from "../../components/ui/EmptyState";
import ModuleHeader from "../../components/ui/ModuleHeader";
import MoreActionsMenu from "../../components/ui/MoreActionsMenu";
import Notice from "../../components/ui/Notice";
import ResponsiveDialog from "../../components/ui/ResponsiveDialog";
import {SkeletonCards, SkeletonRegion, SkeletonTable} from "../../components/ui/Skeleton";
import StatusBadge from "../../components/ui/StatusBadge";
import {getRouteMeta} from "../../app/navigation";
import {
  CLIENT_DELETE_CONFIRMATION_WORD,
  canDeleteClients,
  isClientDeleteConfirmed,
  matchesClientSearch,
} from "../../domain/clientModel.mjs";
import {getClientFiscalListLabel} from "../../domain/countryFormCopy.mjs";
import {
  actualizarCliente,
  archivarCliente,
  crearCliente,
  eliminarCliente,
  getClientErrorMessage,
  listarClientes,
  reactivarCliente,
} from "../../services/clientService";
import ClientDetailDialog from "./ClientDetailDialog";
import ClientFormDialog from "./ClientFormDialog";

const MODULE = getRouteMeta("/clientes");
const MODULE_DESCRIPTION = "Las personas y empresas a las que les cotizas y vendes.";

const READ_ROLES = new Set(["OWNER", "ADMIN", "VENTAS", "MEMBER"]);
const WRITE_ROLES = new Set(["OWNER", "ADMIN", "VENTAS"]);

function locationSummary(client) {
  return [client.direccion, client.comunaNombre, client.regionNombre]
    .filter(Boolean)
    .join(", ") || "Sin ubicación";
}

// Clic en la fila o tarjeta: abre la ficha salvo que venga de un botón, enlace o campo interno.
function isInteractiveTarget(event) {
  return Boolean(event.target.closest?.("button, a, input, select, textarea, [role='menu'], [role='menuitem']"));
}

// Cotizar y Editar quedan a la vista; Archivar o Reactivar y Eliminar van en el menú "⋯" para no apretar la
// columna. El contenedor detiene el clic para que no abra la ficha de la fila o tarjeta.
function ClientActions({canDelete, canManage, canQuote, client, onArchive, onDelete, onEdit, onQuote, onReactivate}) {
  const isActive = client.estado === "activo";
  const showQuote = canQuote && client.estado === "activo";
  if (!canManage && !showQuote) return <span className="client-readonly-label">Solo lectura</span>;
  const menuActions = canManage
    ? [
      isActive
        ? {label: "Archivar cliente", onSelect: () => onArchive(client)}
        : {label: "Reactivar cliente", onSelect: () => onReactivate(client)},
      canDelete ? {label: "Eliminar permanentemente", onSelect: () => onDelete(client)} : null,
    ]
    : [];
  return (
    <div className="client-row-actions" onClick={(event) => event.stopPropagation()}>
      {showQuote && (
        <button
          type="button"
          className="client-row-actions__labeled"
          onClick={() => onQuote(client)}
          aria-label={`Cotizar para ${client.nombreRazonSocial}`}
          title="Nueva cotización para este cliente"
        >
          <AppIcon icon={FilePlus2} size={17} />
          Cotizar
        </button>
      )}
      {canManage && isActive && (
        <button
          type="button"
          onClick={() => onEdit(client)}
          aria-label={`Editar a ${client.nombreRazonSocial}`}
          title="Editar cliente"
        >
          <AppIcon icon={Pencil} size={17} />
        </button>
      )}
      {canManage && (
        <MoreActionsMenu
          actions={menuActions}
          iconOnly
          label={`Más acciones de ${client.nombreRazonSocial}`}
          menuLabel={`Acciones de ${client.nombreRazonSocial}`}
        />
      )}
    </div>
  );
}

function ClientsManager({businessId, canCreateQuotes = false, countryCode = "CL", role}) {
  const location = useLocation();
  const navigate = useNavigate();
  const createRequested = Boolean(location.state?.openCreateClient);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [formState, setFormState] = useState({open: createRequested && WRITE_ROLES.has(role), client: null});
  const [confirmation, setConfirmation] = useState(null);
  const [changingStatus, setChangingStatus] = useState(false);
  const [detailClient, setDetailClient] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const canRead = READ_ROLES.has(role);
  const canManage = WRITE_ROLES.has(role);
  const canDelete = canDeleteClients(role);
  // Clientes Persona y Empresa conviven en la lista: Bolivia dice "CI o NIT", Chile y el resto como siempre.
  const fiscalLabel = getClientFiscalListLabel(countryCode);

  const loadClients = useCallback(async () => {
    if (!businessId || !canRead) {
      setClients([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      setClients(await listarClientes(businessId));
    } catch (error) {
      setLoadError(getClientErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [businessId, canRead]);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  useEffect(() => {
    if (createRequested) navigate("/clientes", {replace: true, state: {}});
  }, [createRequested, navigate]);

  const visibleClients = useMemo(
    () =>
      clients.filter(
        (client) =>
          (!statusFilter || client.estado === statusFilter) &&
          matchesClientSearch(client, search)
      ),
    [clients, search, statusFilter]
  );

  const openCreate = () => {
    setFeedback("");
    setFeedbackIsError(false);
    setFormState({open: true, client: null});
  };

  // NewQuotePage ya acepta el cliente preseleccionado por projectContext; el
  // backend vuelve a leer el cliente al guardar, así que el snapshot es solo
  // para mostrarlo.
  const openQuote = (client) => {
    navigate("/cotizaciones/nueva", {
      state: {projectContext: {clienteId: client.clienteId, clienteSnapshot: client}},
    });
  };

  const openEdit = (client) => {
    setFeedback("");
    setFeedbackIsError(false);
    setFormState({open: true, client});
  };

  const saveClient = async (payload) => {
    if (formState.client) {
      await actualizarCliente(
        businessId,
        formState.client.clienteId,
        payload
      );
      setFeedback("Cliente actualizado correctamente.");
    } else {
      await crearCliente(businessId, payload);
      setFeedback("Cliente creado correctamente.");
    }
    setFeedbackIsError(false);
    await loadClients();
  };

  const confirmStatusChange = async () => {
    if (!confirmation || changingStatus) return;
    setChangingStatus(true);
    setFeedback("");
    setFeedbackIsError(false);
    try {
      if (confirmation.action === "archive") {
        await archivarCliente(businessId, confirmation.client.clienteId);
        setFeedback(`Cliente archivado. Su ${fiscalLabel} continúa reservado.`);
      } else {
        await reactivarCliente(businessId, confirmation.client.clienteId);
        setFeedback("Cliente reactivado correctamente.");
      }
      setConfirmation(null);
      await loadClients();
    } catch (error) {
      setFeedback(getClientErrorMessage(error));
      setFeedbackIsError(true);
      setConfirmation(null);
    } finally {
      setChangingStatus(false);
    }
  };

  const openDelete = (client) => {
    setFeedback("");
    setFeedbackIsError(false);
    setDeleteConfirmation("");
    setDeleteError("");
    setDeleteTarget(client);
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConfirmation("");
    setDeleteError("");
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting || !isClientDeleteConfirmed(deleteConfirmation)) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await eliminarCliente(businessId, deleteTarget.clienteId, deleteConfirmation);
      setFeedback(`Cliente eliminado permanentemente. Su ${fiscalLabel} quedó libre.`);
      setFeedbackIsError(false);
      setDeleteTarget(null);
      setDeleteConfirmation("");
      await loadClients();
    } catch (error) {
      setDeleteError(getClientErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  if (!businessId || !canRead) {
    return (
      <section className="erp-page clients-page">
        <ModuleHeader description={MODULE_DESCRIPTION} icon={MODULE.icon} title={MODULE.title} />
        <div className="erp-empty-state" role="alert">
          No tienes permisos para consultar clientes en el negocio activo.
        </div>
      </section>
    );
  }

  const hasFilters = Boolean(search.trim() || statusFilter);
  const confirmationIsArchive = confirmation?.action === "archive";
  // Lista realmente vacía (cargada, sin error y sin clientes): el único botón principal vive en el
  // vacío y la cabecera no recibe acciones. Con datos, o con filtros sin resultados, se ve la lista.
  const showEmpty = !loading && !loadError && clients.length === 0;
  const chips = !loadError && (!loading || clients.length > 0)
    ? [`${clients.length} ${clients.length === 1 ? "cliente" : "clientes"}`]
    : [];

  return (
    <section className="erp-page clients-page">
      <ModuleHeader
        actions={canManage ? <Button icon={Plus} onClick={openCreate}>Nuevo cliente</Button> : null}
        chips={chips}
        description={MODULE_DESCRIPTION}
        hasData={!showEmpty}
        icon={MODULE.icon}
        title={MODULE.title}
      />

      {!canManage && (
        <Notice variant="warning" className="client-message--warning">
          Tu perfil tiene acceso de lectura. Los perfiles autorizados deben crear y
          modificar clientes.
        </Notice>
      )}
      {feedback && (
        <div
          className={`client-message${feedbackIsError ? " client-message--error" : ""}`}
          role={feedbackIsError ? "alert" : "status"}
          aria-live="polite"
        >
          {feedback}
        </div>
      )}
      {loadError && (
        <div className="client-message client-message--error" role="alert">
          <span>{loadError}</span>
          <Button
            type="button"
            variant="secondary"
            icon={RefreshCw}
            onClick={loadClients}
          >
            Reintentar
          </Button>
        </div>
      )}

      {showEmpty ? (
        <EmptyState
          action={canManage ? {label: "Crear primer cliente", icon: Plus, onClick: openCreate} : undefined}
          description={canManage
            ? "Crea el primer cliente para comenzar tu registro comercial."
            : "Propietario o Administrador pueden registrar el primer cliente."}
          icon={MODULE.icon}
          title="Aún no hay clientes"
        />
      ) : <section className="erp-panel" aria-labelledby="clients-list-title">
        <div className="erp-panel-header clients-panel-header">
          <div>
            <h2 id="clients-list-title" className="erp-panel-title">
              Clientes registrados
            </h2>
            <p className="erp-secondary-text">
              {hasFilters
                ? `${visibleClients.length} de ${clients.length} clientes`
                : `${clients.length} ${clients.length === 1 ? "cliente" : "clientes"}`}
            </p>
          </div>
        </div>

        <div className="erp-filters clients-filters no-print">
          <label className="erp-field clients-search-field">
            <span className="erp-field__label">Buscar por nombre o {fiscalLabel}</span>
            <span className="clients-search-control">
              <AppIcon icon={Search} size={18} />
              <input
                className="erp-control"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                maxLength={200}
                placeholder="Ej.: Acme o 12.345.678-5"
              />
            </span>
          </label>
          <label className="erp-field">
            <span className="erp-field__label">Estado</span>
            <select
              className="erp-control"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">Todos</option>
              <option value="activo">Activos</option>
              <option value="archivado">Archivados</option>
            </select>
          </label>
        </div>

        {loading ? (
          <SkeletonRegion label="Cargando clientes del negocio activo...">
            <SkeletonTable className="erp-desktop-only" columns={5} twoLine />
            <SkeletonCards className="erp-card-list erp-mobile-only" />
          </SkeletonRegion>
        ) : !loadError && visibleClients.length === 0 ? (
          <div className="erp-empty-state clients-empty-state">
            <AppIcon icon={UsersRound} size={28} />
            <h3>No hay coincidencias</h3>
            <p>{`Prueba con otro nombre, ${fiscalLabel} o estado.`}</p>
          </div>
        ) : !loadError ? (
          <>
            <div className="erp-table-region erp-desktop-only">
              <table className="erp-table clients-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Contacto</th>
                    <th>Ubicación</th>
                    <th>Estado</th>
                    <th className={`clients-actions-column${canCreateQuotes ? " clients-actions-column--quote" : ""}`}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleClients.map((client) => (
                    <tr
                      className="clients-table__row"
                      key={client.clienteId}
                      onClick={(event) => { if (!isInteractiveTarget(event)) setDetailClient(client); }}
                    >
                      <td>
                        <strong className="clients-table__name">
                          <button type="button" className="client-name-link" onClick={() => setDetailClient(client)}>
                            {client.nombreRazonSocial}
                          </button>
                        </strong>
                        <span className="clients-table__secondary">
                          {client.tipoCliente === "persona" ? "Persona" : "Empresa"} · {client.identificadorFiscalValor || client.rut}
                        </span>
                      </td>
                      <td>
                        <ContactLinks
                          countryCode={countryCode}
                          email={client.email}
                          name={client.nombreRazonSocial}
                          telefono={client.telefono}
                        />
                      </td>
                      <td>{locationSummary(client)}</td>
                      <td>
                        <StatusBadge
                          variant={client.estado === "activo" ? "success" : "neutral"}
                        >
                          {client.estado === "activo" ? "Activo" : "Archivado"}
                        </StatusBadge>
                      </td>
                      <td className="clients-actions-column">
                        <ClientActions
                          canDelete={canDelete}
                          canManage={canManage}
                          canQuote={canCreateQuotes}
                          client={client}
                          onArchive={(item) => setConfirmation({client: item, action: "archive"})}
                          onDelete={openDelete}
                          onEdit={openEdit}
                          onQuote={openQuote}
                          onReactivate={(item) => setConfirmation({client: item, action: "reactivate"})}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="erp-card-list erp-mobile-only">
              {visibleClients.map((client) => (
                <article
                  className="erp-record-card client-card client-card--clickable"
                  key={client.clienteId}
                  onClick={(event) => { if (!isInteractiveTarget(event)) setDetailClient(client); }}
                >
                  <header className="erp-record-card__header">
                    <div>
                      <h3 className="erp-record-card__title">
                        <button type="button" className="client-name-link" onClick={() => setDetailClient(client)}>
                          {client.nombreRazonSocial}
                        </button>
                      </h3>
                      <span className="clients-table__secondary">
                        {client.tipoCliente === "persona" ? "Persona" : "Empresa"} · {client.identificadorFiscalValor || client.rut}
                      </span>
                    </div>
                    <StatusBadge
                      variant={client.estado === "activo" ? "success" : "neutral"}
                    >
                      {client.estado === "activo" ? "Activo" : "Archivado"}
                    </StatusBadge>
                  </header>
                  <dl className="client-card__details">
                    <div>
                      <dt>Contacto</dt>
                      <dd>
                        <ContactLinks
                          countryCode={countryCode}
                          email={client.email}
                          name={client.nombreRazonSocial}
                          telefono={client.telefono}
                        />
                      </dd>
                    </div>
                    <div><dt>Ubicación</dt><dd>{locationSummary(client)}</dd></div>
                  </dl>
                  <ClientActions
                    canDelete={canDelete}
                    canManage={canManage}
                    canQuote={canCreateQuotes}
                    client={client}
                    onArchive={(item) => setConfirmation({client: item, action: "archive"})}
                    onDelete={openDelete}
                    onEdit={openEdit}
                    onQuote={openQuote}
                    onReactivate={(item) => setConfirmation({client: item, action: "reactivate"})}
                  />
                </article>
              ))}
            </div>
          </>
        ) : null}
      </section>}

      {detailClient && (
        <ClientDetailDialog
          businessId={businessId}
          canDelete={canDelete}
          canManage={canManage}
          client={detailClient}
          countryCode={countryCode}
          onArchive={(item) => setConfirmation({client: item, action: "archive"})}
          onClose={() => setDetailClient(null)}
          onDelete={openDelete}
          onEdit={openEdit}
          onReactivate={(item) => setConfirmation({client: item, action: "reactivate"})}
        />
      )}

      <ClientFormDialog
        client={formState.client}
        countryCode={countryCode}
        onClose={() => setFormState({open: false, client: null})}
        onSubmit={saveClient}
        open={formState.open}
      />

      <ResponsiveDialog
        description={
          confirmationIsArchive
            ? `El cliente dejará de estar activo, pero su ${fiscalLabel} seguirá reservado.`
            : "El cliente volverá a estar disponible para las operaciones del negocio."
        }
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={changingStatus}
              onClick={() => setConfirmation(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant={confirmationIsArchive ? "danger" : "primary"}
              loading={changingStatus}
              onClick={confirmStatusChange}
            >
              {changingStatus
                ? "Procesando..."
                : confirmationIsArchive
                  ? "Archivar cliente"
                  : "Reactivar cliente"}
            </Button>
          </>
        }
        onClose={() => {
          if (!changingStatus) setConfirmation(null);
        }}
        open={Boolean(confirmation)}
        size="small"
        title={confirmationIsArchive ? "Archivar cliente" : "Reactivar cliente"}
      >
        <p className="client-confirmation-copy">
          {confirmation?.client.nombreRazonSocial}
        </p>
      </ResponsiveDialog>

      <ResponsiveDialog
        description={deleteTarget ? `Vas a eliminar a ${deleteTarget.nombreRazonSocial}.` : ""}
        eyebrow="Clientes"
        footer={(
          <>
            <Button type="button" variant="secondary" disabled={deleting} onClick={closeDelete}>Cancelar</Button>
            <Button
              type="button"
              variant="danger"
              loading={deleting}
              disabled={!isClientDeleteConfirmed(deleteConfirmation)}
              onClick={confirmDelete}
            >
              {deleting ? "Eliminando..." : "Eliminar permanentemente"}
            </Button>
          </>
        )}
        onClose={closeDelete}
        open={Boolean(deleteTarget)}
        size="small"
        title="Eliminar cliente"
      >
        <div className="provider-delete">
          <p className="provider-delete__warning">Esta acción es permanente y no se puede deshacer. Se perderán:</p>
          <ul className="provider-delete__list">
            <li>el registro del cliente,</li>
            <li>{`su ${fiscalLabel}, que quedará libre para registrarse de nuevo.`}</li>
          </ul>
          <p className="provider-delete__note">
            Solo se puede eliminar un cliente sin historial (cotizaciones, ventas, trabajos, vehículos, órdenes de trabajo ni pacientes veterinarios).
            Si lo tiene, solo se puede archivar.
          </p>
          <label className="erp-field provider-delete__field">
            <span>Para confirmar, escribe <strong>{CLIENT_DELETE_CONFIRMATION_WORD}</strong></span>
            <input
              className="erp-control"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={deleteConfirmation}
              disabled={deleting}
              onChange={(event) => setDeleteConfirmation(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  confirmDelete();
                }
              }}
            />
          </label>
          {deleteError && (
            <div className="client-message client-message--error" role="alert">{deleteError}</div>
          )}
        </div>
      </ResponsiveDialog>
    </section>
  );
}

export default ClientsManager;
