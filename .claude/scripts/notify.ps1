# Windows toast when a Claude Code session in this project finishes or waits for input.
# Called by the Stop and Notification hooks in settings.local.json; the hook payload arrives on stdin.
param([string]$Event = "Stop")

$project = "AI Chatbot"
# Sounds play through this process (the "Windows PowerShell" channel in the volume mixer),
# not the quieter "System sounds" channel the toast's own audio uses. Any .wav works.
$soundDone = "$env:WINDIR\Media\tada.wav"
$soundNeed = "$env:WINDIR\Media\Windows Notify Calendar.wav"
$repeat = 2
$payload = $null
try { $payload = [Console]::In.ReadToEnd() | ConvertFrom-Json } catch {}

if ($Event -eq "Notification") {
    $title = "$project - Claude cần bạn"
    $body = if ($payload -and $payload.message) { $payload.message } else { "Claude đang chờ input" }
} else {
    $title = "$project - Claude xong việc"
    $body = "Session đã xong lượt, quay lại terminal để xem."
}

$esc = { param($s) [System.Security.SecurityElement]::Escape($s) }
$xml = @"
<toast><visual><binding template="ToastGeneric">
<text>$(& $esc $title)</text><text>$(& $esc $body)</text>
</binding></visual><audio silent="true"/></toast>
"@

[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xml)
# AppId of Windows PowerShell — registered on every Windows 10/11, so the toast is allowed to show.
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show(
    [Windows.UI.Notifications.ToastNotification]::new($doc))

$wav = if ($Event -eq "Notification") { $soundNeed } else { $soundDone }
if (Test-Path $wav) {
    $player = New-Object System.Media.SoundPlayer $wav
    for ($i = 0; $i -lt $repeat; $i++) { $player.PlaySync() }
}
