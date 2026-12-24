param([Parameter(Mandatory=$true)][string]$Exe)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Net.Http
$references = @([System.Windows.Automation.AutomationElement].Assembly.Location,
  [System.Windows.Automation.ControlType].Assembly.Location,
  [System.Windows.Rect].Assembly.Location, [System.Net.Http.HttpClient].Assembly.Location, 'System.Web')
$source = Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $PSScriptRoot 'InstalledMail.cs')
Add-Type -TypeDefinition $source -ReferencedAssemblies $references
[InstalledMail]::Run($Exe)
# Run has returned, so every check passed. UI Automation can still crash PowerShell while it shuts down
# (0xC0020001 from a background RPC thread); leave without running finalizers.
Write-Host 'UI teardown: finished'
[Console]::Out.Flush()
[Environment]::Exit(0)
