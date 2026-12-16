export const OFFLINE_SERVER_PS1 = [
  'param(',
  '  [int]$Port = 4321,',
  '  [string]$RootDir = ""',
  ')',
  '',
  '$ErrorActionPreference = "Stop"',
  'if ([string]::IsNullOrWhiteSpace($RootDir)) {',
  '  $RootDir = Join-Path $PSScriptRoot "app"',
  '}',
  '',
  'if (-not (Test-Path $RootDir)) {',
  '  Write-Host "[SERBU 21 Offline] Folder aplikasi tidak ditemukan: $RootDir" -ForegroundColor Red',
  '  exit 1',
  '}',
  '',
  '$mimeTypes = @{',
  '  ".html" = "text/html; charset=utf-8"',
  '  ".htm"  = "text/html; charset=utf-8"',
  '  ".js"   = "application/javascript; charset=utf-8"',
  '  ".mjs"  = "application/javascript; charset=utf-8"',
  '  ".css"  = "text/css; charset=utf-8"',
  '  ".json" = "application/json; charset=utf-8"',
  '  ".webmanifest" = "application/manifest+json; charset=utf-8"',
  '  ".svg"  = "image/svg+xml"',
  '  ".png"  = "image/png"',
  '  ".jpg"  = "image/jpeg"',
  '  ".jpeg" = "image/jpeg"',
  '  ".gif"  = "image/gif"',
  '  ".webp" = "image/webp"',
  '  ".ico"  = "image/x-icon"',
  '  ".woff" = "font/woff"',
  '  ".woff2" = "font/woff2"',
  '  ".ttf"  = "font/ttf"',
  '  ".wasm" = "application/wasm"',
  '  ".txt"  = "text/plain; charset=utf-8"',
  '}',
  '',
  '$listener = New-Object System.Net.HttpListener',
  '$prefix = "http://127.0.0.1:$Port/"',
  '$listener.Prefixes.Add($prefix)',
  '',
  'try {',
  '  $listener.Start()',
  '} catch {',
  '  Write-Host "[SERBU 21 Offline] Port $Port sudah digunakan atau akses ditolak. Tutup instance lain terlebih dahulu." -ForegroundColor Yellow',
  '  exit 0',
  '}',
  '',
  'Write-Host "======================================================" -ForegroundColor Cyan',
  'Write-Host " SERBU 21 OFFLINE SERVER AKTIF" -ForegroundColor Green',
  'Write-Host " Alamat Lokal : $prefix" -ForegroundColor White',
  'Write-Host " Folder App   : $RootDir" -ForegroundColor Gray',
  'Write-Host " Jangan tutup jendela ini selama SERBU 21 digunakan." -ForegroundColor Yellow',
  'Write-Host "======================================================" -ForegroundColor Cyan',
  '',
  '$fullRoot = [System.IO.Path]::GetFullPath($RootDir)',
  '',
  'try {',
  '  while ($listener.IsListening) {',
  '    $context = $listener.GetContext()',
  '    $request = $context.Request',
  '    $response = $context.Response',
  '',
  '    try {',
  '      $rawPath = $request.Url.AbsolutePath',
  '      if ([string]::IsNullOrWhiteSpace($rawPath) -or $rawPath -eq "/") {',
  '        $rawPath = "/index.html"',
  '      }',
  '',
  '      if ($rawPath -eq "/api/health") {',
  '        $healthBytes = [System.Text.Encoding]::UTF8.GetBytes(\'{"status":"ok","service":"serbu21-offline-local","offline":true}\')',
  '        $response.StatusCode = 200',
  '        $response.ContentType = "application/json; charset=utf-8"',
  '        $response.ContentLength64 = $healthBytes.Length',
  '        $response.OutputStream.Write($healthBytes, 0, $healthBytes.Length)',
  '        $response.OutputStream.Close()',
  '        continue',
  '      }',
  '',
  '      $decodedPath = [System.Uri]::UnescapeDataString($rawPath).TrimStart("/")',
  '      $safeRel = $decodedPath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)',
  '      $candidate = [System.IO.Path]::GetFullPath((Join-Path $fullRoot $safeRel))',
  '',
  '      if (-not $candidate.StartsWith($fullRoot, [System.StringComparison]::OrdinalIgnoreCase)) {',
  '        $response.StatusCode = 403',
  '        $response.OutputStream.Close()',
  '        continue',
  '      }',
  '',
  '      if ((Test-Path $candidate) -and (Get-Item $candidate).PSIsContainer) {',
  '        $candidate = Join-Path $candidate "index.html"',
  '      }',
  '',
  '      if (-not (Test-Path $candidate)) {',
  '        $extCheck = [System.IO.Path]::GetExtension($candidate)',
  '        if ([string]::IsNullOrEmpty($extCheck)) {',
  '          $candidate = Join-Path $fullRoot "index.html"',
  '        }',
  '      }',
  '',
  '      if (Test-Path $candidate -PathType Leaf) {',
  '        $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()',
  '        $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }',
  '        $bytes = [System.IO.File]::ReadAllBytes($candidate)',
  '        $response.StatusCode = 200',
  '        $response.ContentType = $contentType',
  '        $response.AddHeader("Cache-Control", "no-cache")',
  '        if ($request.HttpMethod -ne "HEAD") {',
  '          $response.ContentLength64 = $bytes.Length',
  '          $response.OutputStream.Write($bytes, 0, $bytes.Length)',
  '        }',
  '      } else {',
  '        $response.StatusCode = 404',
  '      }',
  '    } catch {',
  '      try { $response.StatusCode = 500 } catch {}',
  '    } finally {',
  '      try { $response.OutputStream.Close() } catch {}',
  '    }',
  '  }',
  '} finally {',
  '  $listener.Stop()',
  '  $listener.Close()',
  '}',
  '',
].join('\r\n');

export const OFFLINE_WIN_RUN_BAT = [
  '@echo off',
  'setlocal enabledelayedexpansion',
  'title SERBU 21 - Mode Offline Komputer Lokal',
  'cd /d "%~dp0"',
  '',
  'set "PORT=4321"',
  'set "APP_URL=http://127.0.0.1:%PORT%/"',
  '',
  'if not exist "%~dp0app\\index.html" (',
  '  echo [ERROR] Folder "app\\index.html" tidak ditemukan!',
  '  echo Pastikan seluruh isi file ZIP sudah diekstrak sebelum dijalankan.',
  '  pause',
  '  exit /b 1',
  ')',
  '',
  'echo Memeriksa server lokal SERBU 21 Offline...',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri \'http://127.0.0.1:4321/api/health\' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"',
  'if %errorlevel% neq 0 (',
  '  echo Menyalakan server lokal offline di port %PORT%...',
  '  start "SERBU 21 Offline Server" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File "%~dp0server-offline.ps1" -Port %PORT%',
  '  set /a TRIES=0',
  '  :wait_loop',
  '  set /a TRIES+=1',
  '  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Sleep -Milliseconds 500; try { $r = Invoke-WebRequest -UseBasicParsing -Uri \'http://127.0.0.1:4321/api/health\' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"',
  '  if %errorlevel% equ 0 goto open_browser',
  '  if !TRIES! lss 16 goto wait_loop',
  ')',
  '',
  ':open_browser',
  'echo Membuka aplikasi SERBU 21 di jendela desktop...',
  'set "EDGE_PATH=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
  'set "EDGE_PATH64=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
  'set "CHROME_PATH=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
  'set "CHROME_PATH32=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
  '',
  'if exist "%CHROME_PATH%" (',
  '  start "" "%CHROME_PATH%" --app="%APP_URL%"',
  '  exit /b 0',
  ')',
  'if exist "%CHROME_PATH32%" (',
  '  start "" "%CHROME_PATH32%" --app="%APP_URL%"',
  '  exit /b 0',
  ')',
  'if exist "%EDGE_PATH%" (',
  '  start "" "%EDGE_PATH%" --app="%APP_URL%"',
  '  exit /b 0',
  ')',
  'if exist "%EDGE_PATH64%" (',
  '  start "" "%EDGE_PATH64%" --app="%APP_URL%"',
  '  exit /b 0',
  ')',
  '',
  'start "" "%APP_URL%"',
  'exit /b 0',
  '',
].join('\r\n');

export const OFFLINE_WIN_SHORTCUT_BAT = [
  '@echo off',
  'title Pasang Shortcut Desktop - SERBU 21 Offline',
  'cd /d "%~dp0"',
  '',
  'echo Membuat shortcut "SERBU 21 Offline" di Desktop Windows...',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath(\'Desktop\'); $lnkPath = Join-Path $desktop \'SERBU 21 Offline.lnk\'; $sc = $ws.CreateShortcut($lnkPath); $sc.TargetPath = Join-Path \'%~dp0\' \'JALANKAN-SERBU-21.bat\'; $sc.WorkingDirectory = \'%~dp0\'; $sc.Description = \'SERBU 21 SDN Rawa Badak Utara 21 (Mode Offline)\'; $ico = Join-Path \'%~dp0\' \'app\\favicon.ico\'; if (Test-Path $ico) { $sc.IconLocation = $ico }; $sc.WindowStyle = 7; $sc.Save(); Write-Host \'Shortcut berhasil dibuat di:\' $lnkPath -ForegroundColor Green"',
  '',
  'echo.',
  'echo Selesai! Klik ikon "SERBU 21 Offline" di Desktop Anda untuk membuka aplikasi.',
  'pause',
  '',
].join('\r\n');

export const OFFLINE_MAC_COMMAND = `#!/bin/bash
cd "$(dirname "$0")"
PORT=4321

if [ ! -f "./app/index.html" ]; then
  echo "[ERROR] Folder app/index.html tidak ditemukan."
  read -p "Tekan Enter untuk keluar..."
  exit 1
fi

echo "Menyalakan SERBU 21 Offline di http://127.0.0.1:$PORT ..."
if command -v python3 >/dev/null 2>&1; then
  (sleep 1 && open "http://127.0.0.1:$PORT/") &
  python3 -m http.server "$PORT" --directory "./app" --bind 127.0.0.1
elif command -v npx >/dev/null 2>&1; then
  (sleep 1 && open "http://127.0.0.1:$PORT/") &
  npx serve "./app" -l "$PORT"
else
  echo "Silakan pasang Python 3 atau Node.js untuk menjalankan server lokal offline."
  read -p "Tekan Enter untuk keluar..."
fi
`;

export const OFFLINE_LINUX_SH = `#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
PORT=4321

if [ ! -f "./app/index.html" ]; then
  echo "[ERROR] Folder app/index.html tidak ditemukan."
  exit 1
fi

echo "Menyalakan SERBU 21 Offline di http://127.0.0.1:$PORT ..."
if command -v python3 >/dev/null 2>&1; then
  (sleep 1 && (xdg-open "http://127.0.0.1:$PORT/" >/dev/null 2>&1 || true)) &
  python3 -m http.server "$PORT" --directory "./app" --bind 127.0.0.1
elif command -v npx >/dev/null 2>&1; then
  (sleep 1 && (xdg-open "http://127.0.0.1:$PORT/" >/dev/null 2>&1 || true)) &
  npx serve "./app" -l "$PORT"
else
  echo "Pasang python3 atau nodejs untuk menjalankan server lokal offline."
  exit 1
fi
`;

export const OFFLINE_README_TXT = `================================================================================
  SERBU 21 — PAKET INSTALASI OFFLINE UNTUK KOMPUTER LAIN
  SD Negeri Rawa Badak Utara 21 (NPSN 20100673)
================================================================================

Paket ini berisi aplikasi SERBU 21 lengkap beserta seluruh aset offline
sehingga dapat disalin melalui Flashdisk / USB dan dijalankan di komputer lain
TANPA KONEKSI INTERNET.

--------------------------------------------------------------------------------
CARA PASANG & JALANKAN DI WINDOWS 10 / 11 (TANPA PERLU INSTAL NODE/PYTHON)
--------------------------------------------------------------------------------
1. Ekstrak seluruh isi file ZIP ini ke folder komputer tujuan,
   misalnya ke: D:\\SERBU-21-Offline\\
   (Penting: jangan jalankan langsung dari dalam file .ZIP tanpa diekstrak).

2. [OPSIONAL - BUAT IKON DI DESKTOP]
   Klik 2x file: PASANG-SHORTCUT-DESKTOP.bat
   File ini otomatis membuat ikon "SERBU 21 Offline" di layar Desktop Anda.

3. [JALANKAN APLIKASI]
   Klik 2x file: JALANKAN-SERBU-21.bat (atau ikon Desktop "SERBU 21 Offline").
   - Jika muncul peringatan Windows Defender SmartScreen, klik "More info" -> "Run anyway".
   - Aplikasi akan menyalakan server lokal di http://127.0.0.1:4321 dan
     membuka SERBU 21 dalam mode jendela aplikasi desktop (Chrome / Edge).

4. [PASANG SEBAGAI APLIKASI CHROME / EDGE (PWA)]
   Saat jendela Chrome/Edge terbuka, Anda juga dapat mengklik ikon Install
   di pojok kanan atas bilah alamat atau tombol "Install App" di dalam SERBU 21
   agar aplikasi terpasang permanen di Start Menu Windows.

--------------------------------------------------------------------------------
CARA MEMULIHKAN DATA SEKOLAH DI KOMPUTER BARU (OFFLINE)
--------------------------------------------------------------------------------
Jika saat mengunduh paket ini Anda mencentang opsi "Sertakan Data Sekolah":
1. Masuk ke SERBU 21 sebagai Administrator / Guru.
2. Buka menu "Cadangan & Pulihkan" (ikon Database/Backup).
3. Klik "Pilih File (.JSON)" lalu arahkan ke:
   data\\cadangan-serbu21.json
4. Seluruh data siswa, guru, nilai, CP/TP, absensi, dan e-Rapor langsung
   tersedia di komputer baru walaupun sedang offline.

--------------------------------------------------------------------------------
UNTUK MACOS / LINUX
--------------------------------------------------------------------------------
- macOS : Klik kanan "JALANKAN-SERBU-21.command" -> Open (atau jalankan chmod +x).
- Linux : Jalankan "bash jalankan-serbu21.sh" di Terminal.

================================================================================
`;
