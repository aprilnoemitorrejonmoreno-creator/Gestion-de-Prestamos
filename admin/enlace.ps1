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
$secret = Read-Host "Clave secreta de Supabase (entrada oculta)" -AsSecureString
try {
  $url = [Net.NetworkCredential]::new("", $secret).Password | node --env-file="$PSScriptRoot/../.env" "$PSScriptRoot/enlace.mjs" $Sitio $Correo $Tipo
  if ($LASTEXITCODE -ne 0 -or !$url) {throw "No se genero el enlace."}
  if (!$url.StartsWith("$Sitio/#")) {throw "No se pudo comprobar el destino."}
  $mensaje = if ($Tipo -eq "invite") {"Crea tu clave personal de Cartera"} else {"Restablece tu clave de Cartera"}
  Set-Clipboard -Value "$mensaje. Este enlace es privado y de un solo uso. No lo compartas. $url"
  Write-Host "Mensaje copiado. Verifica el chat privado antes de pegarlo. No se ha enviado nada."
} finally {
  if (!$url) {Set-Clipboard -Value "No se genero la invitacion."}
  $secret.Dispose()
  Remove-Variable url -ErrorAction SilentlyContinue
}
