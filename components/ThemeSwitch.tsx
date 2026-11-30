"use client";

import { useEffect, useState } from "react";
import { isDark, onThemeChange, setTheme } from "@/lib/theme";

export default function ThemeSwitch() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(isDark()); return onThemeChange(setDark); }, []);
  return (
    <button className="theme" type="button" aria-pressed={dark} onClick={() => setTheme(!dark)} title={dark ? "Switch to light" : "Switch to dark"}>
      <span aria-hidden="true">{dark ? "☀" : "☾"}</span> {dark ? "Light" : "Dark"}
    </button>
  );
}
