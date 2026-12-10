/** localStorage key holding the chosen theme. */
export const THEME_KEY = "folio::theme";

/** localStorage key holding the chosen interface text scale. */
export const TEXT_SCALE_KEY = "folio::text-scale";

/** Applied to <html> briefly during a manual toggle so colours cross-fade. */
export const THEME_ANIM_CLASS = "theme-anim";

/**
 * Runs before first paint to set `dark` on <html>, so the page never flashes
 * the wrong theme. Kept as a string because it has to be inlined into the
 * document head and executed synchronously.
 *
 * Dark is the default, not the OS preference: the design is built for it. A
 * saved choice always wins, so light is one toggle away and it sticks.
 */
export const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});var d=s?s==="dark":true;document.documentElement.classList.toggle("dark",d);var t=localStorage.getItem(${JSON.stringify(
  TEXT_SCALE_KEY,
)});if(t)document.documentElement.style.setProperty("--app-text-scale",t)}catch(e){}})()`;
