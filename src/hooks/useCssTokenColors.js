import {useMemo, useSyncExternalStore} from "react";

// Chart.js pinta con strings JS y no puede leer var(). En vez de copiar a mano
// los valores de tokens.css (como hacen los gráficos anteriores), este hook
// los resuelve desde el CSS ya aplicado, y se recalcula al cambiar el tema.
//
// Se observa data-theme Y data-palette: grafito es data-theme="dark" más
// data-palette="graphite", así que pasar de Oscuro a Grafito no cambia
// data-theme y usePrefersDarkMode (que solo distingue claro/oscuro) no avisa.
function subscribe(onChange) {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme", "data-palette"]});
  return () => observer.disconnect();
}

function themeKey() {
  const root = document.documentElement;
  return `${root.getAttribute("data-theme") || ""}|${root.getAttribute("data-palette") || ""}`;
}

// Grafito = data-theme="dark" + data-palette="graphite". Los gráficos con
// colores fijos en JS lo usan para leer tokens solo en esa variante.
export function isGraphitePalette() {
  return typeof document !== "undefined" && document.documentElement.getAttribute("data-palette") === "graphite";
}

export default function useCssTokenColors(tokenNames) {
  const activeTheme = useSyncExternalStore(subscribe, themeKey, () => "");
  const key = tokenNames.join("|");
  return useMemo(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return {};
    const styles = window.getComputedStyle(document.documentElement);
    return Object.fromEntries(key.split("|").map((name) => [name, styles.getPropertyValue(name).trim() || undefined]));
  }, [activeTheme, key]);
}
