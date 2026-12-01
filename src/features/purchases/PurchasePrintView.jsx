import React from "react";
import {CubeIcon} from "../../components/BrandLogo";
import {resolveDocumentCompany} from "../../domain/companySnapshot.mjs";
import {buildDocumentFooterParts, buildNetTotalsRows, getLegalNameBelowTitle} from "../../domain/documentPrintLayout.mjs";
import {getCountryFormCopy} from "../../domain/countryFormCopy.mjs";
import {adaptDocumentAmountDecimals} from "../../domain/localization.mjs";
import {mulRound, sumMoney} from "../../domain/money.mjs";
import {getPurchaseDocumentTypeLabel, getPurchaseStatusLabel} from "../../domain/purchaseModel.mjs";
import {formatDate, formatMoney} from "../../utils/formatters";

// Total de la fila. Una línea guardada trae `totalLinea`; el borrador de Nueva compra no, y se calcula igual que el servidor
// (purchaseModel) con los decimales del documento. Con 0 decimales (Chile, o un documento anterior) es entero.
const lineTotal = (item, decimals = 0) => {
  if (Number.isFinite(item.totalLinea)) return item.totalLinea;
  const gross = mulRound(Number(item.cantidad || 0), Number(item.costoUnitario || 0), decimals);
  return sumMoney([gross, -mulRound(gross, Number(item.descuentoPct || 0), decimals, 100)], decimals);
};
const hasText = (value) => Boolean(String(value ?? "").trim());
const joinNonEmpty = (values, separator = " · ") => values.filter(hasText).join(separator);
const itemTypeLabel = (value) => ({producto: "Producto", servicio: "Servicio", actividad: "Actividad"})[value] || "Ítem";

function OptionalLine({label, value}) {
  if (!hasText(value)) return null;
  return <p>{label && <strong>{label}: </strong>}{value}</p>;
}

function visibleObservation(purchase) {
  const value = String(purchase.observaciones || "").trim();
  if (!value) return "";
  const expected = purchase.recepcionNumero ? `Originada desde ${purchase.recepcionNumero}` : "";
  const normalized = value.toLocaleLowerCase("es-CL");
  if (expected && normalized === expected.toLocaleLowerCase("es-CL")) return "";
  return /^originada desde recepci[oó]n$/.test(normalized) ? "" : value;
}

function taxLabel(purchase) {
  const rate = new Intl.NumberFormat(purchase.locale || "es-CL", {maximumFractionDigits: 2})
    .format(Number(purchase.tasaIva || 0) * 100);
  return `${purchase.impuestoNombre || "Impuesto"} ${rate}%`;
}

export default function PurchasePrintView({company: liveCompany = {}, purchase}) {
  const company = resolveDocumentCompany(purchase, liveCompany);
  const provider = purchase.proveedorSnapshot || {};
  const items = Array.isArray(purchase.items) ? purchase.items : [];
  const sourceDocument = purchase.documentoOrigen || {};
  const money = (value) => formatMoney(value, purchase.moneda, purchase.locale);
  const brand = company.nombreComercial || company.razonSocial || "Empresa compradora";
  const observation = visibleObservation(purchase);
  const hasDocument = purchase.tipoDocumento !== "sin_documento";
  const documentNet = sourceDocument.neto ?? purchase.neto;
  const documentTax = sourceDocument.impuestoMonto ?? purchase.iva;
  const documentTotal = sourceDocument.total ?? purchase.total;
  const discounts = Number(purchase.descuentoTotal || 0);
  const footer = buildDocumentFooterParts(company, brand);
  const amountDecimals = adaptDocumentAmountDecimals(purchase, purchase.moneda);

  return <article className="po-document-preview purchase-document-preview">
    <header className="po-document-preview__header">
      <div className="po-document-preview__company">
        <div className="po-document-preview__logo">{company.logoUrl ? <img src={company.logoUrl} alt={`Logo ${brand}`} /> : <CubeIcon size={38} strokeWidth={1.6} />}</div>
        <div><h2>{brand}</h2><OptionalLine value={getLegalNameBelowTitle(company, brand)} /><OptionalLine label={company.identificadorFiscalTipo || "Identificación fiscal"} value={company.identificadorFiscalValor || company.rut} /><OptionalLine label={getCountryFormCopy(purchase.paisCodigo || liveCompany?.paisCodigo).businessActivityLabel} value={company.giro} /><OptionalLine value={joinNonEmpty([company.direccion, company.comunaNombre || company.ciudad, company.regionEstado || company.regionNombre])} /><OptionalLine value={joinNonEmpty([company.email, company.telefono])} /></div>
      </div>
      <div className="po-document-preview__identity"><span>Compra</span><strong>{purchase.numero || "Compra por asignar"}</strong><dl><div><dt>Fecha</dt><dd>{purchase.fechaCompra ? formatDate(purchase.fechaCompra, purchase.locale) : "-"}</dd></div><div><dt>Estado</dt><dd>{getPurchaseStatusLabel(purchase.estado || "borrador")}</dd></div><div><dt>Moneda</dt><dd>{purchase.moneda || "CLP"}</dd></div></dl></div>
    </header>

    <section className="purchase-document-preview__info-grid">
      <div>
        <h3>Proveedor</h3>
        <OptionalLine value={provider.razonSocial || "Proveedor no seleccionado"} />
        <OptionalLine label={provider.identificadorFiscalTipo || "Identificación fiscal"} value={provider.identificadorFiscalValor || provider.rut} />
        <OptionalLine label="Contacto" value={provider.personaContacto} />
        <OptionalLine value={joinNonEmpty([provider.email, provider.telefono])} />
        <OptionalLine value={joinNonEmpty([provider.direccion, provider.comunaNombre, provider.regionNombre], ", ")} />
      </div>
      <div>
        <h3>Datos de compra</h3>
        <OptionalLine label="Documento" value={getPurchaseDocumentTypeLabel(purchase.tipoDocumento)} />
        {hasDocument && <OptionalLine label="Número" value={purchase.numeroDocumentoProveedor || "Sin número"} />}
        <OptionalLine label="Fecha de compra" value={purchase.fechaCompra ? formatDate(purchase.fechaCompra, purchase.locale) : "-"} />
        {hasDocument && <OptionalLine label="Fecha documento" value={purchase.fechaDocumento ? formatDate(purchase.fechaDocumento, purchase.locale) : ""} />}
        {hasDocument && <OptionalLine label="Vencimiento" value={sourceDocument.fechaVencimiento ? formatDate(sourceDocument.fechaVencimiento, purchase.locale) : ""} />}
        <OptionalLine label="Orden de compra" value={purchase.ordenCompraNumero} />
        <OptionalLine label="Recepción" value={purchase.recepcionNumero} />
        {hasDocument && <OptionalLine label="Resumen" value={`Neto ${money(documentNet)} · ${purchase.impuestoNombre || "IVA"} ${money(documentTax)} · Total ${money(documentTotal)}`} />}
      </div>
    </section>

    {items.length === 0 ? <div className="po-document-preview__empty">Agrega productos, servicios o actividades para completar la compra.</div> : <div className="po-document-preview__table-wrap">
      <table>
        <thead><tr><th>Código</th><th>Producto, servicio o actividad</th><th>Unidad</th><th className="numeric">Cant.</th><th className="numeric">Costo unitario</th><th className="numeric">Desc.</th><th className="numeric">Total</th></tr></thead>
        <tbody>{items.map((item, index) => <tr key={item.lineaId || `${item.itemId}-${index}`}>
          <td>{item.codigo || index + 1}</td>
          <td><strong>{item.nombre}</strong><span>{itemTypeLabel(item.tipoItem)}{item.descripcion ? ` · ${item.descripcion}` : ""}</span></td>
          <td>{item.unidad || "—"}</td>
          <td className="numeric">{item.cantidad}</td>
          <td className="numeric">{money(item.costoUnitario)}</td>
          <td className="numeric">{Number(item.descuentoPct || 0) ? `${item.descuentoPct}%` : "—"}</td>
          <td className="numeric"><strong>{money(lineTotal(item, amountDecimals))}</strong></td>
        </tr>)}</tbody>
      </table>
    </div>}

    <section className="po-document-preview__totals">{buildNetTotalsRows({subtotal: purchase.subtotal, descuentoTotal: discounts, neto: purchase.neto}).map((row) => <TotalRow key={row.key} label={row.label} value={row.negative ? `-${money(row.amount)}` : money(row.amount)} />)}<TotalRow label={taxLabel(purchase)} value={money(purchase.iva)} /><TotalRow label="Total" value={money(purchase.total)} strong /></section>
    {hasText(purchase.condicionesPago) && <section className="po-document-preview__section"><h3>Condiciones comerciales</h3><p>{purchase.condicionesPago}</p></section>}
    {hasText(observation) && <section className="po-document-preview__section"><h3>Observaciones</h3><p>{observation}</p></section>}
    <footer><span>{footer.left}</span><span>{footer.right}</span></footer>
  </article>;
}

function TotalRow({label, value, strong = false}) {
  return <div className={strong ? "po-document-preview__total" : ""}><span>{label}</span><strong>{value}</strong></div>;
}
