const systemTheme=matchMedia("(prefers-color-scheme: dark)")
const themeKey="cartera.tema"
let manualTheme
try { manualTheme=localStorage.getItem(themeKey) } catch {}
function setInitialTheme(){
  const theme=manualTheme==="dark"||manualTheme==="light"?manualTheme:systemTheme.matches?"dark":"light"
  document.documentElement.dataset.theme=theme
  const meta=document.querySelector('meta[name="theme-color"]')
  if(meta)meta.setAttribute("content",theme==="dark"?"#081c30":"#f5f9fa")
}
setInitialTheme()
