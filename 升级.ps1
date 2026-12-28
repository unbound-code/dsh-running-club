param([string]$NodePath,[string]$OldKb,[switch]$Apply,[switch]$MergeTopics)
$ErrorActionPreference='Stop'
if(!$NodePath){
    $runtime=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if(!$runtime){throw '未找到 Node.js。请将 Node.js 24 加入 PATH，或用 -NodePath 指定受信任的 node.exe 完整路径。Harness 运行时可在用户目录 .dsh\dsh-runtimes 下查找。'}
    $NodePath=$runtime.Source
}
$NodePath=(Resolve-Path -LiteralPath $NodePath).Path
$major=& $NodePath -p 'parseInt(process.versions.node)'
if($LASTEXITCODE -ne 0 -or [int]$major -lt 24){throw '需要 Node.js 24 或更高版本。'}
if($MergeTopics -and !$Apply){throw 'Use -Apply together with -MergeTopics.'}
if($Apply -and !$OldKb){throw 'Specify -OldKb first.'}
Push-Location -LiteralPath $PSScriptRoot
try{
 & $NodePath tests/offline.cjs --verify
 if($LASTEXITCODE -ne 0){throw 'Precheck failed. Use a fresh extraction.'}
 if($OldKb){
  & .\import-updates.ps1 -NodePath $NodePath -OldKb $OldKb -Preview:(!$Apply) -MergeTopics:$MergeTopics
  if($Apply){
   & $NodePath tests/offline.cjs
   if($LASTEXITCODE -ne 0){throw 'Postcheck failed. Keep old registration.'}
  }
 }
 Write-Host 'No Harness profile was changed. Follow the registration steps in README.md.'
}finally{Pop-Location}
