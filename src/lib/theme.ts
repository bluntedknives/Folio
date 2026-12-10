/** localStorage key holding the chosen theme. */
export const THEME_KEY = "folio::theme";

/** Applied to <html> briefly during a manual toggle so colours cross-fade. */
export const THEME_ANIM_CLASS = "theme-anim";

/**
 * Runs before first paint to set `dark` on <html>, so the page never flashes
 * the wrong theme. Kept as a string because it has to be inlined into the
 * document head and executed synchronously.
 *
 * Light is the default, matching the documentation frame the design follows.
 * A saved choice always wins, so dark is one toggle away and it sticks.
 */
export const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});var d=s?s==="dark":false;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;
