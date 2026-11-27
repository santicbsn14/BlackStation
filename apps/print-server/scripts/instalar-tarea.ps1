#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Registra (o borra con -Desinstalar) la tarea de Windows que levanta el print server al iniciar.

.DESCRIPTION
  pm2 startup no funciona en Windows. Esta tarea corre `pm2 resurrect` al iniciar el sistema
  (30 s de demora, para que levanten la red y el USB), con el usuario actual, sin necesidad de
  iniciar sesion (S4U, no guarda la contrasena) y con privilegios maximos.

  Tambien deja la variable de usuario PM2_HOME=C:\BlackStation\.pm2, asi la tarea y la terminal
  del usuario usan el mismo daemon de PM2.

  Correrlo desde la cuenta del usuario del local, con "Ejecutar como administrador".

.EXAMPLE
  .\scripts\instalar-tarea.ps1
  .\scripts\instalar-tarea.ps1 -Desinstalar
#>
param(
  [switch]$Desinstalar
)

$ErrorActionPreference = 'Stop'
$NombreTarea = 'BlackStation Print Server'
$Pm2Home = 'C:\BlackStation\.pm2'

if ($Desinstalar) {
  if (Get-ScheduledTask -TaskName $NombreTarea -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $NombreTarea -Confirm:$false
    Write-Host "Tarea '$NombreTarea' borrada."
  } else {
    Write-Host "La tarea '$NombreTarea' no existe."
  }
  return
}

# Mismo daemon para la tarea y para la terminal del usuario.
[Environment]::SetEnvironmentVariable('PM2_HOME', $Pm2Home, 'User')
$env:PM2_HOME = $Pm2Home
New-Item -ItemType Directory -Force -Path $Pm2Home | Out-Null

$pm2 = (Get-Command pm2.cmd -ErrorAction SilentlyContinue).Source
if (-not $pm2) {
  throw 'No se encontro pm2. Instalarlo con "npm i -g pm2" (desde esta misma cuenta) y volver a correr el script.'
}

if (-not (Test-Path (Join-Path $Pm2Home 'dump.pm2'))) {
  Write-Warning "No hay procesos guardados en $Pm2Home. Antes de reiniciar, correr 'pm2 start ecosystem.config.cjs' y 'pm2 save' en una terminal nueva (con PM2_HOME ya seteada)."
}

$usuario = "$env:USERDOMAIN\$env:USERNAME"

# La tarea no carga las variables del usuario: PM2_HOME va explicita en la accion.
$accion = New-ScheduledTaskAction -Execute 'cmd.exe' `
  -Argument "/c set `"PM2_HOME=$Pm2Home`" && `"$pm2`" resurrect"

$disparador = New-ScheduledTaskTrigger -AtStartup
$disparador.Delay = 'PT30S'

$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType S4U -RunLevel Highest

# Notebook: que corra y no se corte con bateria; sin limite de tiempo.
$opciones = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $NombreTarea `
  -Action $accion -Trigger $disparador -Principal $principal -Settings $opciones `
  -Description 'Levanta el print server de Black Station (pm2 resurrect) al iniciar Windows.' `
  -Force | Out-Null

Write-Host "Tarea '$NombreTarea' registrada para $usuario."
Write-Host "PM2_HOME=$Pm2Home (variable de usuario). Abrir una terminal nueva para que la tome."
