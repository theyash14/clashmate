# Builds the real ClashMate and signs it, with NSH's own command. The version and build number are in nsh.json.
# The key is the only .p12, .pfx, .jks or .keystore file in ..\signing. Its password comes from the credential file (.xml)
# beside it, which only the owner's Windows account can open. It is never shown.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
$signing = Join-Path (Split-Path $root) "signing"
$app = Get-Content (Join-Path $root "nsh.json") -Raw | ConvertFrom-Json
$out = Join-Path $root "release"
$name = "clashmate-$($app.version)-$($app.build)-arm64-v8a"

if (Test-Path "$out\clashmate-$($app.version)-*.apk") { throw "Version $($app.version) was built before. Raise version and build in nsh.json." }
$key = @(Get-ChildItem $signing -File | Where-Object Extension -In ".p12", ".pfx", ".jks", ".keystore")
$saved = @(Get-ChildItem $signing -File -Filter *.xml)
if ($key.Count -ne 1 -or $saved.Count -ne 1) { throw "$signing needs exactly one key file and one credential file." }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr" }

Push-Location $root
try {
    $password = Import-Clixml $saved[0].FullName
    if ($password -is [pscredential]) { $password = $password.Password }
    $env:NSH_KEYSTORE_PASSWORD = [Net.NetworkCredential]::new("", $password).Password
    nsh package --target android --abi arm64-v8a --id com.theyash.clashmate --name ClashMate `
        --keystore $key[0].FullName --key-alias clashmate-github-release -o .nsh\release
    if ($LASTEXITCODE -ne 0) { throw "It was not built or signed. A stack trace above that names a password means it is not the one of the key." }
} finally {
    Remove-Item Env:NSH_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
    Pop-Location
}
New-Item -ItemType Directory -Force $out | Out-Null
# With its symbols, the library makes a native crash of this version readable.
Copy-Item "$root\.nsh\rust-describe\android-release\symbols\arm64-v8a\libnsh.so" "$out\$name-symbols.so"
Copy-Item "$root\.nsh\release\ClashMate.apk" "$out\$name.apk"
Write-Host "Done: $out\$name.apk"
