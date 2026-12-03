// jspdf-autotable aplica `columnStyles[n].halign` solo a las celdas del cuerpo: el encabezado de una columna numérica
// quedaba a la izquierda, lejos de sus cifras. Este hook (para la opción `didParseCell` de autoTable) alinea a la derecha
// el encabezado de cada columna marcada `numeric`. Lo comparten los PDF de cotización y de orden de compra.
export function alignNumericHeaders(columns) {
  return (data) => {
    if (data.section === "head" && columns[data.column.index]?.numeric) data.cell.styles.halign = "right";
  };
}
