param(
  [Parameter(Mandatory)][string]$Sitio,
  [Parameter(Mandatory)][string]$Correo,
  [ValidateSet("invite","recovery")][string]$Tipo="invite"
)
$ErrorActionPreference = "Stop"
$Sitio = $Sitio.TrimEnd("/")
if ($Sitio -cnotmatch '^https://[a-z0-9-]+\.netlify\.app$') {throw "Revisa el dominio definitivo de Netlify."}
if ($Sitio -ne "https://cartera-personal-bo.netlify.app") {throw "El sitio no corresponde a esta cartera."}
$landingResponse = Invoke-WebRequest -Uri "$Sitio/" -UseBasicParsing -MaximumRedirection 0
if ($landingResponse.StatusCode -ne 200 -or $landingResponse.Content -notmatch '/app.js') {throw "La web no esta disponible."}
$check = Invoke-WebRequest -Uri "$Sitio/invitacion" -Method Post -ContentType "application/json" -Body '{}' -SkipHttpErrorCheck
if ($check.StatusCode -ne 400 -or $check.Headers['Content-Type'] -notmatch 'application/json' -or ($check.Content | ConvertFrom-Json).error -notmatch 'enlace') {throw "Revisa la funcion de invitaciones antes de continuar."}
Write-Host "Cartera | $Correo | $Sitio"
Write-Host "En Supabase abre API Keys > Secret keys. Copia el valor completo que empieza por sb_secret_."
$url = $null
$secret = Read-Host "Pega la clave con Ctrl+V y pulsa Enter (entrada oculta)" -AsSecureString
try {
  $url = [Net.NetworkCredential]::new("", $secret).Password | node --env-file="$PSScriptRoot/../.env" "$PSScriptRoot/enlace.mjs" $Sitio $Correo $Tipo
  if ($LASTEXITCODE -ne 0 -or !$url) {
    Write-Warning "No se genero el mensaje. No pegues el contenido del portapapeles en WhatsApp."
    return
  }
  $ruta = if ($Tipo -eq "invite") {"invitacion"} else {"restablecer"}
  if ($url -isnot [string] -or !$url.StartsWith("$Sitio/#$ruta=")) {
    Write-Warning "No se pudo verificar el enlace."
    return
  }
  $mensaje = if ($Tipo -eq "invite") {"Te invito a Cartera. Crea tu propia contraseña"} else {"Restablece tu contraseña de Cartera"}
  do {
    Set-Clipboard -Value "$mensaje. Este enlace es privado y de un solo uso. No lo compartas. $url"
    Write-Host "Mensaje copiado. Pegalo directamente en el chat privado de la destinataria con Ctrl+V. No se ha enviado nada."
    $opcion = Read-Host "Para copiar el MISMO enlace otra vez, escribe C y pulsa Enter. Para terminar, pulsa Enter"
  } while ($opcion -eq "C")
} finally {
  $secret.Dispose()
  Remove-Variable url -ErrorAction SilentlyContinue
}
