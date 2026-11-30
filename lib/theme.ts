/** Light is the default. Dark is set by the header switch and stored per browser. */
export const THEME_KEY = "atlas-theme";

export const isDark = () => typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";

export function setTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch {}
}

/** Calls back with the new value whenever the theme attribute changes. Returns an unsubscribe. */
export function onThemeChange(cb: (dark: boolean) => void) {
  const obs = new MutationObserver(() => cb(isDark()));
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

/** Runs before paint so a stored dark choice doesn't flash light first. */
export const THEME_BOOT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;
