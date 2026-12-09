param([Parameter(Mandatory=$true)][string]$Output)
$ErrorActionPreference = 'Stop'
$src = (Resolve-Path (Join-Path $PSScriptRoot '../ambiente-virtual')).Path
$csc = "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
$work = Join-Path $env:TEMP ([guid]::NewGuid())
$payload = New-Item -Type Directory "$work/payload" -Force
try {
    & $csc /nologo /target:winexe "/out:$payload/Ambiente.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll windows\ambiente-virtual\Ambiente.cs
    if ($LASTEXITCODE) { throw 'Falha na compilação do Ambiente' }
    & $csc /nologo /target:exe "/out:$payload/CloudBridge.exe" /r:System.Web.Extensions.dll /r:System.Management.dll windows\ambiente-virtual\CloudBridge.cs
    if ($LASTEXITCODE) { throw 'Falha na compilação do Cloud Bridge' }
    Copy-Item "$src/extensao","$src/com.rodrinox.cloud.json","$src/marca.png" $payload -Recurse
    Compress-Archive "$payload/*" "$work/payload.zip"
    & $csc /nologo /target:winexe "/out:$Output" /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/resource:$work/payload.zip,payload" windows\instalador\Setup.cs
    if ($LASTEXITCODE) { throw 'Falha na compilação do instalador' }
} finally { Remove-Item $work -Recurse -Force }
