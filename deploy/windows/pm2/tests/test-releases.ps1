# Offline test of Get-ReleasesToRemove (lib.ps1) on a temp folder tree.
# Run: powershell -NoProfile -File test-releases.ps1   (5.1)  or  pwsh -NoProfile -File test-releases.ps1
$ErrorActionPreference = 'Stop'
$env:LOKER_ROOT = Join-Path ([IO.Path]::GetTempPath()) ("loker-reltest-" + [guid]::NewGuid().ToString('N'))
. (Join-Path $PSScriptRoot '..\lib.ps1')

$failed = 0
function Assert-Eq($Want, $Got, $Label) {
    if ($Want -ceq $Got) { Write-Host "ok   $Label" }
    else { Write-Host "FAIL $Label (want '$Want', got '$Got')"; $script:failed++ }
}
function New-Rel([string]$Name, [bool]$Good, [int]$AgeMinutes) {
    $d = Join-Path $Releases $Name
    New-Item -ItemType Directory -Force -Path $d | Out-Null
    if ($Good) {
        New-Item -ItemType Directory -Force -Path (Join-Path $d 'apps\web\.next') | Out-Null
        Set-Content (Join-Path $d 'apps\web\.next\BUILD_ID') 'x'
    } else {
        Set-Content (Join-Path $d 'leftover.txt') 'x'
    }
    (Get-Item $d).LastWriteTime = (Get-Date).AddMinutes(-$AgeMinutes)
}
function Names($list) { return (@($list | ForEach-Object { $_.Name } | Sort-Object) -join ',') }

try {
    # 5 good, one old husk, one fresh husk, one old and one newer *.failed
    foreach ($n in '01', '02', '03', '04', '05') { New-Rel "20260101-0$n" $true 600 }
    New-Rel '20260102-husk-old' $false 600
    New-Rel '20260102-husk-new' $false 1
    New-Rel '20260103-a.failed' $false 600
    New-Rel '20260104-b.failed' $false 600
    $cur = Join-Path $Releases '20260101-005'

    $r = Get-ReleasesToRemove $Releases $cur 3
    # keep newest 3 good (005,004,003); remove 001,002; old husk and the older .failed go; fresh husk and newest .failed stay
    Assert-Eq '20260101-001,20260101-002,20260102-husk-old,20260103-a.failed' (Names $r) 'newest 3 good kept, husks and old failed removed'

    # current is an older release: it and the good one below it stay on top of the newest 3
    $cur = Join-Path $Releases '20260101-002'
    $r = Get-ReleasesToRemove $Releases $cur 3
    Assert-Eq '20260102-husk-old,20260103-a.failed' (Names $r) 'current (002) and previous (001) protected'

    # husks and failed do not count toward keep: keep=1 still keeps 1 GOOD one
    $cur = Join-Path $Releases '20260101-005'
    $r = Get-ReleasesToRemove $Releases $cur 1
    Assert-Eq '20260101-001,20260101-002,20260101-003,20260102-husk-old,20260103-a.failed' (Names $r) 'keep=1: newest good plus previous good stay'

    Assert-Eq '' (Names (Get-ReleasesToRemove (Join-Path $Releases 'nope') '' 3)) 'missing folder'
} finally {
    Remove-Item -Recurse -Force $env:LOKER_ROOT -ErrorAction SilentlyContinue
}
Write-Host ("PowerShell {0}: {1}" -f $PSVersionTable.PSVersion, $(if ($failed) { "$failed FAILED" } else { 'all passed' }))
exit $(if ($failed) { 1 } else { 0 })
