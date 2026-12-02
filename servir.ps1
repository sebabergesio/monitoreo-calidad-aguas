# Inicia un servidor local para abrir la web de monitoreo.
Set-Location -Path $PSScriptRoot
Write-Host "Abrí http://localhost:8000 en el navegador. Ctrl+C para detener." -ForegroundColor Cyan
python -m http.server 8000
