# Prueba de la app de Windows de verdad (la de humo solo cubre la versión Electron): la abre con un
# perfil temporal, espera más que el temporizador de arranque (20 s), prueba un enlace a otra página
# (la app lo rechaza), mira que el motor siga a la vista y que la ventana se cierre bien. Sale con 1 si algo falla. Tarda unos 30 s.
# Uso:  .\tools\comprobar-windows.ps1 [-Exe ruta\ImageTo3D.exe]
param([string]$Exe = "$PSScriptRoot\..\src\ImageTo3D\bin\Debug\net10.0-windows\ImageTo3D.exe", [int]$Port = 9349)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:TEMP "imageto3d-prueba-$([guid]::NewGuid().ToString('N'))"
$env:WEBVIEW2_USER_DATA_FOLDER = $dir
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"
$none = [Threading.CancellationToken]::None

function Get-Engine([string]$js) {
    $page = (Invoke-RestMethod "http://127.0.0.1:$Port/json") | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
    $ws = [Net.WebSockets.ClientWebSocket]::new()
    $ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, $none).Wait()
    $msg = @{ id = 1; method = 'Runtime.evaluate'; params = @{ expression = $js; returnByValue = $true } } | ConvertTo-Json -Compress
    $ws.SendAsync([ArraySegment[byte]]::new([Text.Encoding]::UTF8.GetBytes($msg)), 'Text', $true, $none).Wait()
    $buf = New-Object byte[] 65536
    $n = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), $none).Result.Count
    $ws.Dispose()
    ([Text.Encoding]::UTF8.GetString($buf, 0, $n) | ConvertFrom-Json).result.result.value
}

$app = Start-Process $Exe -PassThru
try {
    Start-Sleep 23
    [void](Get-Engine 'location.href = "https://example.invalid/"')
    Start-Sleep 2
    $motor = Get-Engine '!!window.__engineReady'
    $vista = Get-Engine 'document.visibilityState'   # «hidden» si el host lo ha tapado con el panel de error
    $app.Refresh(); [void]$app.CloseMainWindow()
    $cierra = $app.WaitForExit(5000)
} finally {
    if (-not $app.HasExited) { Stop-Process -Id $app.Id -Force }
    Start-Sleep 1
    Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
}
$ok = $motor -and $vista -eq 'visible' -and $cierra
"$(if ($ok) { 'BIEN' } else { 'MAL' }): motor listo=$motor, vista a los 25 s=$vista, se cierra=$cierra"
exit [int](-not $ok)
