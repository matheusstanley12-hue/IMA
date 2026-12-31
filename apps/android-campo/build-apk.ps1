param(
  [string]$VersionName = "1.0.0",
  [string]$OutputApk = "IMA-Campo-v1.0.apk"
)

$ErrorActionPreference = "Stop"

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BuildDir = Join-Path $ProjectDir "build"
$DistDir = Join-Path $ProjectDir "dist"
$ResDir = Join-Path $ProjectDir "res"
$SrcDir = Join-Path $ProjectDir "src"
$AssetsDir = Join-Path $ProjectDir "assets"
$Manifest = Join-Path $ProjectDir "AndroidManifest.xml"
$KeystoreDir = Join-Path $BuildDir "keys"
$Keystore = Join-Path $KeystoreDir "debug.keystore"

$SdkDir = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$BuildTools = Join-Path $SdkDir "build-tools\35.0.0"
$AndroidJar = Join-Path $SdkDir "platforms\android-35\android.jar"

$JavaBin = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin" } else { "C:\Program Files\Microsoft\jdk-17.0.20.101-hotspot\bin" }

$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"
$Javac = Join-Path $JavaBin "javac.exe"
$Jar = Join-Path $JavaBin "jar.exe"
$Keytool = Join-Path $JavaBin "keytool.exe"

foreach ($tool in @($Aapt2, $D8, $ZipAlign, $ApkSigner, $AndroidJar, $Javac, $Jar, $Keytool)) {
  if (-not (Test-Path $tool)) {
    throw "Ferramenta necessária não encontrada: $tool"
  }
}

Write-Host "[1/7] Preparando diretórios de build..."
$CompiledRes = Join-Path $BuildDir "compiled_res"
$GenDir = Join-Path $BuildDir "gen"
$ClassesDir = Join-Path $BuildDir "classes"
$DexDir = Join-Path $BuildDir "dex"
$BaseApk = Join-Path $BuildDir "base.apk"
$UnsignedApk = Join-Path $BuildDir "unsigned.apk"
$AlignedApk = Join-Path $BuildDir "aligned.apk"
$FinalApk = Join-Path $DistDir $OutputApk

foreach ($d in @($CompiledRes, $GenDir, $ClassesDir, $DexDir, $DistDir)) {
  if (Test-Path $d) { Remove-Item -Recurse -Force $d }
  New-Item -ItemType Directory -Force -Path $d | Out-Null
}
New-Item -ItemType Directory -Force -Path $KeystoreDir | Out-Null

# Ensure logos and icons are synced
$WebPublic = Resolve-Path (Join-Path $ProjectDir "..\web\public")
$WwwDir = Join-Path $AssetsDir "www"
New-Item -ItemType Directory -Force -Path $WwwDir | Out-Null
Copy-Item (Join-Path $WebPublic "logo-ima.png") (Join-Path $WwwDir "logo-ima.png") -Force
Copy-Item (Join-Path $WebPublic "logo-proflux.png") (Join-Path $WwwDir "logo-proflux.png") -Force

if (-not (Test-Path (Join-Path $ResDir "mipmap-xxxhdpi\ic_launcher.png"))) {
  Write-Host "[1b] Gerando ícones Android..."
  node (Join-Path $ProjectDir "generate-icons.mjs")
  if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar ícones" }
}

Write-Host "[2/7] Compilando recursos Android (aapt2 compile)..."
& $Aapt2 compile --dir $ResDir -o $CompiledRes
if ($LASTEXITCODE -ne 0) { throw "Falha em aapt2 compile" }

Write-Host "[3/7] Vinculando manifesto, recursos e assets (aapt2 link)..."
$FlatFiles = Get-ChildItem -Path $CompiledRes -Filter "*.flat" | ForEach-Object { $_.FullName }
& $Aapt2 link -I $AndroidJar --manifest $Manifest -A $AssetsDir --java $GenDir -o $BaseApk --auto-add-overlay $FlatFiles
if ($LASTEXITCODE -ne 0) { throw "Falha em aapt2 link" }

Write-Host "[4/7] Compilando código Java (javac)..."
$JavaSources = @()
$JavaSources += Get-ChildItem -Path $SrcDir -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
$JavaSources += Get-ChildItem -Path $GenDir -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
& $Javac -encoding UTF-8 --release 8 -cp $AndroidJar -d $ClassesDir $JavaSources
if ($LASTEXITCODE -ne 0) { throw "Falha em javac" }

Write-Host "[5/7] Gerando classes.dex (d8)..."
$ClassFiles = Get-ChildItem -Path $ClassesDir -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
$env:JAVA_HOME = Split-Path -Parent $JavaBin
& $D8 --lib $AndroidJar --min-api 24 --output $DexDir $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "Falha em d8" }

Write-Host "[6/7] Normalizando caminhos ZIP, empacotando classes.dex e alinhando APK (zipalign)..."
if (Test-Path $UnsignedApk) { Remove-Item -Force $UnsignedApk }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$srcZip = [System.IO.Compression.ZipFile]::OpenRead($BaseApk)
$dstStream = [System.IO.File]::Open($UnsignedApk, [System.IO.FileMode]::Create)
$dstZip = New-Object System.IO.Compression.ZipArchive($dstStream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($entry in $srcZip.Entries) {
    $normName = $entry.FullName -replace '\\', '/'
    $level = if ($normName -eq 'resources.arsc' -or $normName -match '\.(png|jpg|jpeg|webp)$') {
      [System.IO.Compression.CompressionLevel]::NoCompression
    } else {
      [System.IO.Compression.CompressionLevel]::Optimal
    }
    $newEntry = $dstZip.CreateEntry($normName, $level)
    $inStream = $entry.Open()
    $outStream = $newEntry.Open()
    try { $inStream.CopyTo($outStream) } finally { $inStream.Dispose(); $outStream.Dispose() }
  }
  $dexPath = Join-Path $DexDir "classes.dex"
  $dexEntry = $dstZip.CreateEntry("classes.dex", [System.IO.Compression.CompressionLevel]::Optimal)
  $dexIn = [System.IO.File]::OpenRead($dexPath)
  $dexOut = $dexEntry.Open()
  try { $dexIn.CopyTo($dexOut) } finally { $dexIn.Dispose(); $dexOut.Dispose() }
} finally {
  $dstZip.Dispose()
  $dstStream.Dispose()
  $srcZip.Dispose()
}
& $ZipAlign -f -p 4 $UnsignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "Falha em zipalign" }

Write-Host "[7/7] Assinando e validando APK (apksigner)..."
if (-not (Test-Path $Keystore)) {
  & $Keytool -genkeypair -v -keystore $Keystore -storepass android -keypass android -alias ima_campo -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=IMA Campo, OU=Proflux Tecnologia, O=Proflux, L=Congonhas, S=MG, C=BR"
  if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar keystore" }
}
& $ApkSigner sign --ks $Keystore --ks-key-alias ima_campo --ks-pass pass:android --key-pass pass:android --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out $FinalApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "Falha ao assinar APK" }

& $ApkSigner verify --verbose $FinalApk
if ($LASTEXITCODE -ne 0) { throw "Falha na verificação do APK assinado" }

$SizeKb = [Math]::Round((Get-Item $FinalApk).Length / 1KB, 1)
Write-Host ""
Write-Host "APK PRONTO: $FinalApk ($SizeKb KB)" -ForegroundColor Green
