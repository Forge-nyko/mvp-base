import React from "react";
import WorkInfoTip from "./WorkInfoTip.jsx";

// Rótulo único del costo acumulado: solo el texto «Costo acumulado» y, en un ⓘ, qué incluye. La Lista y el
// Tablero muestran los totales guardados en el trabajo (getWorkAccumulatedCost), que no incluyen los
// materiales de la Venta; la ficha suma además esos materiales (getWorkCostSummary con saleMaterials) y lo
// dice con `includesSaleMaterials`. El ⓘ también abre con toque, así que sirve en la tarjeta móvil.
const SALE_MATERIALS_HELP = Object.freeze({
  excluded: "No incluye los materiales descontados por la Venta. La ficha del trabajo sí los suma, así que ambas cifras pueden diferir.",
  included: "Incluye los materiales descontados por la Venta. La Lista y el Tablero no los suman, así que ambas cifras pueden diferir.",
});

export default function WorkAccumulatedCostLabel({includesSaleMaterials = false}) {
  return <span className="works-cost-label">Costo acumulado<WorkInfoTip label="Qué incluye el costo acumulado">{includesSaleMaterials ? SALE_MATERIALS_HELP.included : SALE_MATERIALS_HELP.excluded}</WorkInfoTip></span>;
}
