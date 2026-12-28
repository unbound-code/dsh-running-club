param([string]$OldKb=(Join-Path $HOME 'Documents\deepseek-harness\default-workspace\running-coach\kb'))
$ErrorActionPreference='Stop'
$dest=Join-Path $PSScriptRoot 'dsh-running-coach\kb\updates'
$source=Join-Path $OldKb 'updates'
if(!(Test-Path -LiteralPath $source)){throw 'Old kb/updates not found. Use -OldKb with the path to the old kb folder.'}
$pending=@()
foreach($file in Get-ChildItem -LiteralPath $source -Filter '*.md' -File){
  if($file.Name -eq 'README.md' -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)){continue}
  $target=Join-Path $dest $file.Name
  if(Test-Path -LiteralPath $target){
    if((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $target).Hash){throw "Conflict: $target"}
  }else{$pending+=$file}
}
foreach($file in $pending){[IO.File]::Copy($file.FullName,(Join-Path $dest $file.Name),$false)}
Write-Host "Imported $($pending.Count) updates. Old KB and topics.json remain unchanged."
