# Temporal: los ajustes con que nacen Ryubing y Eden, para preparar los de la app
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$d = Join-Path $env:RUNNER_TEMP 'switch'; New-Item -ItemType Directory -Force $d | Out-Null
function Mirar($n, $url, $exe, $datos, $ajustes) {
  Write-Output "== $n $url"
  Invoke-WebRequest $url -OutFile "$d\$n.zip"
  Expand-Archive "$d\$n.zip" "$d\$n"
  $x = Get-ChildItem "$d\$n" -Recurse -Filter $exe | Select-Object -First 1
  Get-ChildItem $x.DirectoryName | ForEach-Object { Write-Output "$($_.Length) $($_.Name)" }
  New-Item -ItemType Directory -Force (Join-Path $x.DirectoryName $datos) | Out-Null
  $p = Start-Process $x.FullName -WorkingDirectory $x.DirectoryName -PassThru
  Start-Sleep 20
  $p.CloseMainWindow() | Out-Null; Start-Sleep 5
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; Start-Sleep 2
  Get-ChildItem (Join-Path $x.DirectoryName $datos) -Recurse -Depth 3 | ForEach-Object { Write-Output $_.FullName.Substring($x.DirectoryName.Length) }
  foreach ($a in $ajustes) { $f = Join-Path (Join-Path $x.DirectoryName $datos) $a; Write-Output "== $a"; if (Test-Path $f) { Get-Content $f } }
}
$r = Invoke-RestMethod 'https://git.ryujinx.app/api/v1/repos/projects/Ryubing/releases/latest'
Mirar 'ryubing' ($r.assets | Where-Object name -like '*win_x64.zip').browser_download_url 'Ryujinx.exe' 'portable' @('Config.json')
$e = Invoke-RestMethod 'https://git.eden-emu.dev/api/v1/repos/eden-emu/eden/releases/latest'
Mirar 'eden' ($e.assets | Where-Object name -like 'Eden-Windows-*amd64-clang-pgo.zip').browser_download_url 'eden.exe' 'user' @('config\qt-config.ini', 'log\eden_log.txt')

Write-Output '== retroarch'
Invoke-WebRequest 'https://buildbot.libretro.com/stable/1.22.2/windows/x86_64/RetroArch.7z' -OutFile "$d\ra.7z"
New-Item -ItemType Directory -Force "$d\ra" | Out-Null
& "$env:SystemRoot\System32\tar.exe" -xf "$d\ra.7z" -C "$d\ra"
$x = Get-ChildItem "$d\ra" -Recurse -Filter retroarch.exe | Select-Object -First 1
Get-ChildItem $x.DirectoryName | ForEach-Object { Write-Output "$($_.Length) $($_.Name)" }
Get-ChildItem (Join-Path $x.DirectoryName 'autoconfig') -ErrorAction SilentlyContinue | ForEach-Object { Write-Output "autoconfig $($_.Name)" }
Get-ChildItem (Join-Path $x.DirectoryName 'autoconfig\sdl2') -ErrorAction SilentlyContinue | ForEach-Object { Write-Output "sdl2 $($_.Name)" }
& $x.FullName --features | Select-String -Pattern 'SDL|XInput|DInput|HID' | ForEach-Object { Write-Output $_.Line }
