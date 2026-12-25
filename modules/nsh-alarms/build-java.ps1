# Compiles the Java half of nsh-alarms into java/out/nsh-alarms.jar (NSH packages jars but does not compile Java).
# Needs a JDK (found on PATH, in JAVA_HOME, or Android Studio's bundled one) and the Android SDK platform 35.
# Run again after changing anything in java/src.
$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $javac = (Get-Command javac -ErrorAction SilentlyContinue).Source
    if (-not $javac) {
        $candidates = @()
        if ($env:JAVA_HOME) { $candidates += Join-Path $env:JAVA_HOME "bin" }
        $candidates += "C:\Program Files\Android\Android Studio\jbr\bin", "$env:LOCALAPPDATA\Programs\Android Studio\jbr\bin"
        $bin = $candidates | Where-Object { Test-Path (Join-Path $_ "javac.exe") } | Select-Object -First 1
        if (-not $bin) { throw "No JDK found: install one or set JAVA_HOME (Android Studio's jbr folder works)." }
        $env:PATH = "$bin;$env:PATH"
    }
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
    $androidJar = Join-Path $sdk "platforms\android-35\android.jar"
    if (-not (Test-Path $androidJar)) { throw "Missing $androidJar (sdkmanager `"platforms;android-35`")" }
    Remove-Item -Recurse -Force java\classes -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force java\classes, java\out | Out-Null
    $sources = Get-ChildItem -Recurse java\src -Filter *.java | ForEach-Object { $_.FullName }
    javac --release 11 -classpath $androidJar -d java\classes @sources
    if ($LASTEXITCODE -ne 0) { throw "javac failed" }
    jar cf java\out\nsh-alarms.jar -C java\classes .
    if ($LASTEXITCODE -ne 0) { throw "jar failed" }
    Write-Host "built java\out\nsh-alarms.jar"
} finally {
    Pop-Location
}
