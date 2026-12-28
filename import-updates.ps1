param([string]$NodePath,[Parameter(Mandatory=$true)][string]$OldKb,[switch]$Preview,[switch]$MergeTopics)
$ErrorActionPreference='Stop'
if(!$NodePath){
    $runtime=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if(!$runtime){throw '未找到 Node.js。请将 Node.js 24 加入 PATH，或用 -NodePath 指定受信任的 node.exe 完整路径。Harness 运行时可在用户目录 .dsh\dsh-runtimes 下查找。'}
    $NodePath=$runtime.Source
}
$NodePath=(Resolve-Path -LiteralPath $NodePath).Path
$major=& $NodePath -p 'parseInt(process.versions.node)'
if($LASTEXITCODE -ne 0 -or [int]$major -lt 24){throw '需要 Node.js 24 或更高版本。'}
$opts=@((Resolve-Path -LiteralPath $OldKb).Path)
if($Preview){$opts+='--preview'}
if($MergeTopics){$opts+='--merge'}
& $NodePath (Join-Path $PSScriptRoot 'tools\migrate.cjs') @opts
if($LASTEXITCODE -ne 0){throw 'KB migration failed. Keep the old registration.'}
