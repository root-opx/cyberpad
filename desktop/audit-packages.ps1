# Audits the NuGet packages of the solution, transitive ones included, for known vulnerabilities.
# Fails if it finds any, or if the audit itself could not complete. Run it after a restore.
# Used by desktop/build.ps1 (step 3) and by the CI. Works in Windows PowerShell 5.1.
#   powershell -ExecutionPolicy Bypass -File desktop/audit-packages.ps1

$ErrorActionPreference = 'Stop'

$sln = Join-Path $PSScriptRoot 'CyberPad.sln'

# The CLI text is localized, so audit through the JSON output instead.
$auditText = (& dotnet list $sln package --vulnerable --include-transitive --format json) -join "`n"
if ($LASTEXITCODE -ne 0) {
    throw "dotnet list package --vulnerable failed (exit code $LASTEXITCODE)."
}
try {
    $audit = $auditText | ConvertFrom-Json
} catch {
    throw 'Vulnerability audit output could not be parsed.'
}
if ($null -eq $audit -or $null -eq $audit.projects) {
    throw 'Vulnerability audit output has no projects section.'
}
# An audit that could not reach the feed (or otherwise reported problems) must not pass.
$problemList = New-Object System.Collections.Generic.List[string]
$allProblems = @($audit.problems)
foreach ($p in @($audit.projects)) { $allProblems += @($p.problems) }
foreach ($pr in $allProblems) {
    if ($null -eq $pr) { continue }
    $level = ([string]$pr.level).ToLowerInvariant()
    if ($level -eq 'error' -or $level -eq 'warning') {
        $problemList.Add("$($pr.level) $($pr.code) $($pr.text)".Trim())
    }
}
if ($problemList.Count -gt 0) {
    throw ("Vulnerability audit reported problems:`n" + ($problemList -join "`n"))
}
$vulnerable = New-Object System.Collections.Generic.List[string]
foreach ($p in @($audit.projects)) {
    foreach ($f in @($p.frameworks)) {
        if ($null -eq $f) { continue }
        foreach ($pkg in @($f.topLevelPackages) + @($f.transitivePackages)) {
            if ($null -ne $pkg) {
                $vulnerable.Add("$($pkg.id) $($pkg.resolvedVersion) in $($p.path)")
            }
        }
    }
}
if ($vulnerable.Count -gt 0) {
    throw ("Vulnerable packages found:`n" + ($vulnerable -join "`n"))
}
Write-Host 'No vulnerable packages.'
