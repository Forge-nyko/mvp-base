// Regla única de "stock bajo" y "sin stock" para todo el sistema (decisión del dueño del negocio). Pura y sin
// dependencias: la usan inventoryMvp.mjs (lista, recuadro de resumen, filtro y ficha), reportModel.mjs (Reportes e
// Inicio), el panel del Taller y el módulo veterinario. Solo evalúa el stock; qué ítems participan (producto, activo) lo
// decide cada llamador.
//
// - Sin stock: stock actual <= 0. Es un estado aparte, no cuenta como stock bajo.
// - Stock bajo: stock mínimo > 0 Y 0 < stock actual <= stock mínimo (el igual cuenta).
// - Disponible: cualquier otro caso. Con stock mínimo 0 o ausente no hay alerta de stock bajo.
// No existe un umbral general por negocio: la alerta depende solo del mínimo de cada producto.
export const STOCK_LEVEL = Object.freeze({
  OUT: "sin_stock",
  LOW: "stock_bajo",
  AVAILABLE: "disponible",
});

// Nivel de un ítem con `stock` y `stockMinimo` numéricos; null si el stock no es un número (dato ausente).
export function getStockLevel(item) {
  if (item?.stock === null || item?.stock === undefined || item?.stock === "") return null;
  const stock = Number(item.stock);
  if (!Number.isFinite(stock)) return null;
  if (stock <= 0) return STOCK_LEVEL.OUT;
  const minimum = Number(item.stockMinimo);
  return Number.isFinite(minimum) && minimum > 0 && stock <= minimum ? STOCK_LEVEL.LOW : STOCK_LEVEL.AVAILABLE;
}

export function isLowStockByRule(item) {
  return getStockLevel(item) === STOCK_LEVEL.LOW;
}

export function isOutOfStockByRule(item) {
  return getStockLevel(item) === STOCK_LEVEL.OUT;
}
