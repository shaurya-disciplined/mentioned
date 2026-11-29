param(
  [Parameter(Mandatory=$true)][string]$JsonPath,
  [Parameter(Mandatory=$true)][string]$OutputDir
)

$ErrorActionPreference = 'Stop'

if (!(Test-Path $OutputDir)) {
  New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
}

$rawJson = Get-Content -Raw -Path $JsonPath -Encoding UTF8
$phrases = ConvertFrom-Json -InputObject $rawJson

# Pre-load SAPI
Add-Type -AssemblyName System.Speech

# Pre-load Windows Runtime
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType = WindowsRuntime] | Out-Null

$oneCoreSynth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$oneCoreVoices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices

$sapiSynth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$sapiFormat = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

$count = 0
foreach ($item in $phrases) {
  $outWav = Join-Path $OutputDir "$($item.id).wav"
  $text = $item.textToSynthesize
  $voice = $item.voice

  if ($voice -like "*David*" -or $voice -like "*Zira*") {
    $sapiVoiceName = if ($voice -like "*David*") { "Microsoft David Desktop" } else { "Microsoft Zira Desktop" }
    $sapiSynth.SelectVoice($sapiVoiceName)
    $sapiSynth.SetOutputToWaveFile($outWav, $sapiFormat)
    $sapiSynth.Speak($text)
    $sapiSynth.SetOutputToNull()
  } else {
    $targetVoice = $oneCoreVoices | Where-Object { $_.DisplayName -eq $voice } | Select-Object -First 1
    if (-not $targetVoice) {
      throw "OneCore voice $voice not found"
    }
    $oneCoreSynth.Voice = $targetVoice
    $op = $oneCoreSynth.SynthesizeTextToStreamAsync($text)
    $netTask = $asTaskGeneric.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null, @($op))
    $netTask.Wait()
    $stream = $netTask.Result

    $reader = New-Object Windows.Storage.Streams.DataReader($stream)
    $loadOp = $reader.LoadAsync($stream.Size)
    $loadTask = $asTaskGeneric.MakeGenericMethod([System.UInt32]).Invoke($null, @($loadOp))
    $loadTask.Wait()
    $bytes = New-Object byte[] $stream.Size
    $reader.ReadBytes($bytes)
    $reader.Dispose()
    $stream.Dispose()

    [System.IO.File]::WriteAllBytes($outWav, $bytes)
  }
  $count++
}

$sapiSynth.Dispose()
$oneCoreSynth.Dispose()

Write-Output "Successfully synthesized $count audio clips to $OutputDir"
