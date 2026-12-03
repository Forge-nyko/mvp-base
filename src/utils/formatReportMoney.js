import { formatMoney } from "./formatters";

// Alias histórico: el signo menos delante ("-$100") ya lo da el formateador común
// formatMoney, así que Reportes y el resto de pantallas muestran lo mismo.
export function formatReportMoney(value, currency, locale) {
  return formatMoney(value, currency, locale);
}
