// Cantidad con su unidad ("2 unidades", "2 horas", "1 caja"). Helper único de
// presentación: solo pluraliza las palabras completas; una abreviatura (hasta 3
// letras, o con dígitos, punto, barra o espacio) se deja tal cual ("2 kg", "3 m2").
function finiteOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function describeQuantity(quantity, unit, locale = "es-CL") {
  const amount = finiteOrNull(quantity);
  if (amount === null) return "";
  const name = String(unit ?? "").trim() || "unidad";
  const formatted = new Intl.NumberFormat(locale, {maximumFractionDigits: 2}).format(amount);
  let word = name;
  if (amount !== 1 && /^[a-záéíóúüñ]{4,}$/i.test(name)) {
    if (/[aeiouáéíóú]$/i.test(name)) word = `${name}s`;
    else if (!/[sx]$/i.test(name)) word = `${name}es`;
  }
  return `${formatted} ${word}`;
}
