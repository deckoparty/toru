param([Parameter(Mandatory=$true)][string]$Exe)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Net.Http
$references = @([System.Windows.Automation.AutomationElement].Assembly.Location,
  [System.Windows.Automation.ControlType].Assembly.Location,
  [System.Windows.Rect].Assembly.Location, [System.Net.Http.HttpClient].Assembly.Location, 'System.Web')
$source = Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $PSScriptRoot 'InstalledMail.cs')
Add-Type -TypeDefinition $source -ReferencedAssemblies $references
[InstalledMail]::Run($Exe, ($env:TORU_BASELINE -eq '1'))
