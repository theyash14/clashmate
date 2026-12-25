# Builds java/out/nsh-widget.aar from java/src, java/res and java/AndroidManifest.xml (NSH packages libraries but does not
# compile them). Needs a JDK (on PATH, in JAVA_HOME, or Android Studio's), the Android SDK platform 36 and its build tools.
# Run again after changing anything in java/.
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
    $androidJar = Join-Path $sdk "platforms\android-36\android.jar"
    if (-not (Test-Path $androidJar)) { throw "Missing $androidJar (sdkmanager `"platforms;android-36`")" }
    $aapt2 = Join-Path $sdk "build-tools\36.0.0\aapt2.exe"
    if (-not (Test-Path $aapt2)) { throw "Missing $aapt2 (sdkmanager `"build-tools;36.0.0`")" }

    Remove-Item -Recurse -Force java\build -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force java\build\gen, java\build\classes, java\build\aar, java\out | Out-Null
    & $aapt2 compile --dir java\res -o java\build\res.zip
    if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }
    # Only for R: the numbers of its resources are the app's, so none may end up in the classes.
    & $aapt2 link --non-final-ids -I $androidJar --manifest java\AndroidManifest.xml --java java\build\gen `
        --output-text-symbols java\build\aar\R.txt -o java\build\unused.apk java\build\res.zip
    if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }
    $sources = Get-ChildItem -Recurse java\src, java\build\gen -Filter *.java | ForEach-Object { $_.FullName }
    javac --release 11 -Xlint:-options -classpath $androidJar -d java\build\classes @sources
    if ($LASTEXITCODE -ne 0) { throw "javac failed" }
    # NSH makes the R class of the app.
    Get-ChildItem -Recurse java\build\classes -Filter 'R*.class' | Where-Object { $_.Name -match '^R(\$.*)?\.class$' } | Remove-Item
    # The same files make the same library, whenever it is built.
    $date = "--date=2026-01-01T00:00:00Z"
    jar --create $date --no-manifest --file java\build\aar\classes.jar -C java\build\classes .
    if ($LASTEXITCODE -ne 0) { throw "jar failed" }
    Copy-Item java\AndroidManifest.xml java\build\aar
    Copy-Item -Recurse java\res java\build\aar\res
    jar --create $date --no-manifest --file java\out\nsh-widget.aar -C java\build\aar .
    if ($LASTEXITCODE -ne 0) { throw "jar failed" }
    Write-Host "built java\out\nsh-widget.aar"
} finally {
    Pop-Location
}
