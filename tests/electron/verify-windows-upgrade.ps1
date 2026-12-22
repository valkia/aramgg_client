$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:TEST_RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'This test installs software only on a disposable GitHub-hosted Windows runner.'
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$target = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
$feed = 'https://cdn.dtodo.cn/hextech/aramgg-electron/windows/'
$config = (Invoke-RestMethod 'https://data.dtodo.cn/api/client/v1/config').client
if ($config.latestVersion -ne $target -or $config.autoUpdateEnabled -ne $true -or $config.updateFeedUrl -ne $feed) {
    throw 'Unexpected production update settings'
}

$install = Join-Path $env:RUNNER_TEMP 'upgrade\aramgg_client'
$exe = Join-Path $install 'aramgg_client.exe'
$logs = Join-Path (Split-Path $install) 'aramgg_client-data\logs\app-*.log'

function Read-UpdateEvents {
    Get-Content -Path $logs -Encoding UTF8 -ErrorAction SilentlyContinue |
        Where-Object { $_ -match '\[update\]' }
}

function Get-VisibleClient {
    Get-Process -Name aramgg_client -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}

# electron-builder 会将构建号作为 Windows 文件版本的第四段。
function Get-ReleaseVersion($versionInfo) {
    return ([version]$versionInfo.ProductVersion).ToString(3)
}

function Wait-ForResult($label, $seconds, [scriptblock]$probe) {
    $deadline = (Get-Date).AddSeconds($seconds)
    do {
        $result = & $probe
        if ($result) { return $result }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    Read-UpdateEvents | Select-Object -Last 12 | ForEach-Object { Write-Host $_ }
    throw "Timeout waiting for $label"
}

$setup = Start-Process "$env:RUNNER_TEMP\old.exe" -ArgumentList '/S', '/currentuser', "/D=$install" -PassThru
if (-not $setup.WaitForExit(120000) -or $setup.ExitCode -ne 0) { throw 'Initial install failed' }
$installed = (Get-Item $exe).VersionInfo
Write-Host "Installed Windows product version $($installed.ProductVersion)"
if ((Get-ReleaseVersion $installed) -ne $env:OLD_VERSION) { throw 'Wrong installed version' }
Write-Host "Installed $env:OLD_VERSION from the official release"
if (-not (Get-VisibleClient)) {
    Start-Process $exe -ArgumentList '--force-renderer-accessibility'
}
$old = Wait-ForResult 'old app window' 60 { Get-VisibleClient }
# 仅等待正式客户端自行检查、下载，测试不写缓存或覆盖更新地址。
$download = Wait-ForResult 'production download' 600 {
    $line = Read-UpdateEvents | Where-Object { $_ -match 'app update downloaded ' } | Select-Object -Last 1
    if ($line) { ($line -split 'app update downloaded ', 2)[1] | ConvertFrom-Json }
}
if ($download.currentVersion -ne $env:OLD_VERSION -or $download.latestVersion -ne $target) {
    throw 'Unexpected download event'
}
if ((Get-FileHash -LiteralPath $download.downloadedFile).Hash -ne $env:TARGET_SHA256) {
    throw 'Downloaded update does not match the official release'
}
Write-Host "Automatic download $env:OLD_VERSION -> $target verified by SHA-256"
$buttons = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button)
$button = Wait-ForResult 'Restart and install button' 45 {
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($old.MainWindowHandle)
    $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $buttons) |
        Where-Object { $_.Current.IsEnabled -and $_.Current.Name -in @('重启安装','重新啟動並安裝','Restart and install','다시 시작하고 설치') } |
        Select-Object -First 1
}
Write-Host "Invoking $($button.Current.Name)"
$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
$restarted = Wait-ForResult 'new app window after automatic installation' 150 {
    $app = Get-VisibleClient
    if ($app -and $app.Id -ne $old.Id -and (Get-ReleaseVersion $app.MainModule.FileVersionInfo) -eq $target) { $app }
}
Write-Host "Restarted Windows product version $($restarted.MainModule.FileVersionInfo.ProductVersion)"
Wait-ForResult 'new version reports no further update' 90 {
    Read-UpdateEvents | Where-Object { $_ -match 'app update not available ' -and $_.Contains('"currentVersion":"' + $target + '"') }
}
Write-Host "Verified restart into $target, PID $($old.Id) -> $($restarted.Id)"
