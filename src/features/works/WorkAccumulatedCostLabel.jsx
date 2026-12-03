import React from "react";
import WorkInfoTip from "./WorkInfoTip.jsx";

// Rótulo único del costo acumulado: solo el texto «Costo acumulado» y, en un ⓘ, qué incluye. La Lista, el
// Tablero y la ficha muestran la misma cifra: suman horas, gastos y materiales del trabajo más los materiales
// descontados por sus Ventas confirmadas. El ⓘ también abre con toque, así que sirve en la tarjeta móvil.
const COST_HELP = "Suma las horas, los gastos y los materiales del trabajo, incluidos los materiales descontados por la Venta. La Lista, el Tablero y la ficha del trabajo muestran la misma cifra.";

export default function WorkAccumulatedCostLabel() {
  return <span className="works-cost-label">Costo acumulado<WorkInfoTip label="Qué incluye el costo acumulado">{COST_HELP}</WorkInfoTip></span>;
}
