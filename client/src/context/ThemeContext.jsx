/* eslint-disable react-refresh/only-export-components -- shared context and hook */
import { createContext, useContext, useEffect, useState } from "react";
import { applyTheme, readTheme, themes } from "../lib/theme";

const ThemeContext = createContext();

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(theme);
    const sync = (event) => {
      if (event.key === "theme" || event.key === null) setTheme(readTheme());
    };
    update();
    media.addEventListener("change", update);
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("storage", sync);
    };
  }, [theme]);

  const changeTheme = (value) => {
    if (!themes.includes(value)) return;
    try { localStorage.setItem("theme", value); } catch { /* Appearance still works for this tab. */ }
    applyTheme(value);
    setTheme(value);
  };

  return <ThemeContext.Provider value={{ theme, setTheme: changeTheme }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
