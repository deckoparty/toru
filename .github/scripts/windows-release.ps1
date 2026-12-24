param(
    [Parameter(Mandatory)]
    [ValidateSet('validate', 'plan', 'draft')]
    [string] $Phase
)
$ErrorActionPreference = 'Stop'

function Get-ToruVersion {
    $app = Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
    $package = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    $lock = Get-Content -LiteralPath 'package-lock.json' -Raw | ConvertFrom-Json -AsHashtable
    $cargo = Get-Content -LiteralPath 'src-tauri/Cargo.toml' -Raw
    $rustVersion = [regex]::Match($cargo, '(?m)^version\s*=\s*"([^"]+)"\r?$').Groups[1].Value
    $version = $app.version
    if ($version -notmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$' -or
        $package.version -ne $version -or $lock.version -ne $version -or
        $lock.packages[''].version -ne $version -or $rustVersion -ne $version) {
        throw 'Set the same stable version in Tauri, npm, the npm lockfile and Cargo.'
    }
    $parts = $version.Split('.')
    foreach ($part in $parts) {
        if ($part.Length -gt 5 -or [int]$part -gt 65535) {
            throw 'Windows version components must not exceed 65535.'
        }
    }
    return $version
}

function Read-GitHubJson([string] $Endpoint) {
    $result = gh api $Endpoint
    if ($LASTEXITCODE -ne 0) { throw 'Could not read GitHub release state.' }
    return ($result | ConvertFrom-Json)
}

function Test-CurrentVerifiedMain {
    $main = Read-GitHubJson 'repos/deckoparty/toru/branches/main'
    if (-not $main.protected) { throw 'Refusing to release from unprotected main.' }
    if ($main.commit.sha -ne $script:commit) {
        Write-Host 'A newer main commit superseded this verification; no release.'
        return $false
    }
    return $true
}

function Get-NewestReleaseVersion {
    # Existing at the time automation was added: do not release it as an initial side effect.
    $newest = [version]'0.1.0'
    $found = @()
    foreach ($endpoint in @('releases?per_page=100', 'tags?per_page=100')) {
        $found += @(gh api "repos/deckoparty/toru/$endpoint" --paginate --jq '.[] | (.tag_name // .name)')
        if ($LASTEXITCODE -ne 0) { throw 'Unable to verify that the release tag is new.' }
    }
    foreach ($tag in $found) {
        if ($tag -match '^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$') {
            [version] $parsed = $null
            if ([version]::TryParse($Matches[1], [ref]$parsed) -and $parsed -gt $newest) { $newest = $parsed }
        }
    }
    return $newest
}

$version = Get-ToruVersion
if ($Phase -eq 'validate') {
    Write-Output "Version files agree: $version"
    exit
}

$commit = $env:TORU_VERIFIED_SHA
$runId = $env:TORU_VERIFY_RUN
$mode = $env:TORU_WINDOWS_RELEASE_MODE
if ($env:GITHUB_REPOSITORY -ne 'deckoparty/toru' -or $commit -notmatch '^[0-9a-f]{40}$' -or
    $runId -notmatch '^\d+$' -or $mode -notin @('draft', 'publish')) {
    throw 'Invalid release repository, verified commit, check run or mode.'
}
if ((git rev-parse HEAD).Trim() -ne $commit) { throw 'Checkout does not match the verified commit.' }
$run = Read-GitHubJson "repos/deckoparty/toru/actions/runs/$runId"
if ($run.path -ne '.github/workflows/verify.yml' -or $run.event -ne 'push' -or
    $run.head_repository.full_name -ne 'deckoparty/toru' -or $run.head_branch -ne 'main' -or
    $run.head_sha -ne $commit -or $run.conclusion -ne 'success') {
    throw 'Refusing to release anything other than a successful Toru main verification.'
}
if (-not (Test-CurrentVerifiedMain)) { exit }
if ([version]$version -le (Get-NewestReleaseVersion)) {
    Write-Output "No unpublished version bump above the baseline: $version."
    exit
}
if ($Phase -eq 'plan') {
    Add-Content -LiteralPath $env:GITHUB_OUTPUT -Value @('eligible=true', "version=$version")
    exit
}
if ($env:TORU_PLANNED_VERSION -ne $version) { throw 'The built version does not match the release plan.' }

$installers = @(Get-ChildItem -LiteralPath 'src-tauri/target/release/bundle/nsis' -File -Filter '*-setup.exe')
if ($installers.Count -ne 1 -or $installers[0].Length -eq 0) { throw 'Expected one non-empty Windows installer.' }
$filename = 'Toru_{0}_x64-setup.exe' -f $version
if ($installers[0].Name -notlike ('*' + $version + '*x64*')) { throw 'Installer filename did not match the planned Windows version.' }
$stage = Join-Path $env:RUNNER_TEMP "toru-$version"
New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
$installer = Join-Path $stage $filename
$checksum = Join-Path $stage 'SHA256SUMS.txt'
Copy-Item -LiteralPath $installers[0].FullName -Destination $installer
$hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath $checksum -Value "$hash  $filename" -Encoding ascii
# Installed apps read latest.json from the newest published release and accept only a matching signature.
$signature = $installers[0].FullName + '.sig'
if (-not (Test-Path -LiteralPath $signature)) { throw 'The updater signature is missing; check TAURI_SIGNING_PRIVATE_KEY.' }
$manifest = Join-Path $stage 'latest.json'
[ordered]@{
    version = $version
    pub_date = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    platforms = @{ 'windows-x86_64' = @{
        signature = (Get-Content -LiteralPath $signature -Raw).Trim()
        url = "https://github.com/deckoparty/toru/releases/download/v$version/$filename"
    } }
} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding utf8NoBOM
$signingStatus = (Get-AuthenticodeSignature -LiteralPath $installer).Status.ToString()
if ($signingStatus -notin @('NotSigned', 'Valid')) { throw 'Unexpected Authenticode signature status.' }
$notes = "Windows x64 desktop installer. Source: $commit. Verify the included SHA-256 checksum."
if ($signingStatus -eq 'NotSigned') { $notes += ' The installer is not Authenticode-signed. Windows may show an unknown publisher.' }

$tag = "v$version"
gh release create $tag $installer $checksum $manifest --repo deckoparty/toru --target $commit --title "Toru $tag" --draft --notes $notes
if ($LASTEXITCODE -ne 0) { throw 'Could not create and upload the release draft.' }
$draft = gh release view $tag --repo deckoparty/toru --json isDraft,targetCommitish,assets | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $draft.isDraft -or $draft.targetCommitish -ne $commit -or
    $draft.assets.Count -ne 3 -or 'latest.json' -notin $draft.assets.name -or $filename -notin $draft.assets.name -or 'SHA256SUMS.txt' -notin $draft.assets.name -or
    @($draft.assets | Where-Object size -LE 0).Count -ne 0) {
    throw 'The draft or its files did not match the verified build; nothing was published.'
}
if ($mode -eq 'publish') {
    gh release edit $tag --repo deckoparty/toru --draft=false --latest
    if ($LASTEXITCODE -ne 0) { throw 'Could not publish the verified draft.' }
}
