# Read the words off a scan (PDF, JPG or PNG) with Windows' own PDF renderer and text recognition: nothing is
# installed and nothing leaves this computer. Prints one line of ASCII JSON: { pages: [ [ { t, x, y, h, r } ] ], widths: [ ] }, each a
# line of text with its left edge, top, height and right edge in pixels, and each page's width as it was really drawn
# (Windows enlarges a PDF page by the screen's scaling). Run by src/utils/readScan.js.
param([Parameter(Mandatory)][string]$Path, [int]$Width = 1700, [int]$MaxPages = 15)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$forResult = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$forAction = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Result($op, [type]$type) { $forResult.MakeGenericMethod($type).Invoke($null, @($op)).GetAwaiter().GetResult() }
function Wait-Action($op) { $null = $forAction.Invoke($null, @($op)).GetAwaiter().GetResult() }

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { throw 'Windows has no text recognition language installed' }

function Read-Picture($stream, [bool]$fit) {
  $decoder = Wait-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  if ($fit) {
    # A photo is any size: bring it to the width asked for, turned the way its camera says.
    $t = New-Object Windows.Graphics.Imaging.BitmapTransform
    $scale = $Width / $decoder.OrientedPixelWidth
    $t.ScaledWidth = [uint32]($decoder.PixelWidth * $scale); $t.ScaledHeight = [uint32]($decoder.PixelHeight * $scale)
    $t.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
    $bitmap = Wait-Result ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $t, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  } else {
    $bitmap = Wait-Result ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  }
  $null = $widths.Add($bitmap.PixelWidth)
  $result = Wait-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  , @($result.Lines | ForEach-Object {
      $words = @($_.Words); $a = $words[0].BoundingRect; $z = $words[-1].BoundingRect
      @{ t = $_.Text; x = [int]$a.X; y = [int]$a.Y; h = [int]$a.Height; r = [int]($z.X + $z.Width) }
    })
}

$file = Wait-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
$pages = New-Object System.Collections.ArrayList
$widths = New-Object System.Collections.ArrayList
if ([IO.Path]::GetExtension($Path) -eq '.pdf') {
  $pdf = Wait-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
  for ($i = 0; $i -lt [Math]::Min($pdf.PageCount, $MaxPages); $i++) {
    $page = $pdf.GetPage($i)
    $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $options.DestinationWidth = $Width
    Wait-Action ($page.RenderToStreamAsync($stream, $options))
    $null = $pages.Add((Read-Picture $stream $false))
    $stream.Dispose(); $page.Dispose()
  }
} else {
  $streamType = [Windows.Storage.Streams.IRandomAccessStream]
  $null = $pages.Add((Read-Picture (Wait-Result ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) $streamType) $true))
}
$json = ConvertTo-Json -InputObject @{ pages = $pages; widths = $widths } -Depth 6 -Compress
# ASCII, whatever code page the console is on.
[Console]::Out.Write([regex]::Replace($json, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }))
