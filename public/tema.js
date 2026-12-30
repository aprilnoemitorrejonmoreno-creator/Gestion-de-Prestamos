const systemTheme=matchMedia("(prefers-color-scheme: dark)")
const themeKey="cartera.tema"
let manualTheme
try { manualTheme=localStorage.getItem(themeKey) } catch {}
function setInitialTheme(){
  document.documentElement.dataset.theme=manualTheme==="dark"||manualTheme==="light"?manualTheme:systemTheme.matches?"dark":"light"
}
setInitialTheme()
