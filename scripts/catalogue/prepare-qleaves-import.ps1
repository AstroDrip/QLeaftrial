param([Parameter(Mandatory)][string]$Archive,[Parameter(Mandatory)][string]$InputJson,[Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing
[System.IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
$inputRows=Get-Content -Raw -LiteralPath $InputJson | ConvertFrom-Json
$archiveFile=[System.IO.Compression.ZipFile]::OpenRead($Archive)
try {
  $encoder=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
  $quality=[System.Drawing.Imaging.EncoderParameters]::new(1)
  $quality.Param[0]=[System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality,[long]82)
  $manifest=@()
  foreach($row in $inputRows) {
    $entry=$archiveFile.GetEntry($row.image_url)
    if(!$entry){throw "Missing archive entry: $($row.image_url)"}
    $stream=$entry.Open()
    try {
      $image=[System.Drawing.Image]::FromStream($stream)
      try {
        if($image.PropertyIdList -contains 274){
          $orientation=[BitConverter]::ToUInt16($image.GetPropertyItem(274).Value,0)
          $rotation=switch($orientation){2{'RotateNoneFlipX'} 3{'Rotate180FlipNone'} 4{'Rotate180FlipX'} 5{'Rotate90FlipX'} 6{'Rotate90FlipNone'} 7{'Rotate270FlipX'} 8{'Rotate270FlipNone'}}
          if($rotation){$image.RotateFlip([System.Drawing.RotateFlipType]::$rotation)}
        }
        $key=[Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($row.image_url))).ToLowerInvariant()
        $variants=@()
        foreach($size in @(640,1024)){
          $scale=[Math]::Min(1.0,$size/[double][Math]::Max($image.Width,$image.Height))
          $width=[Math]::Max(1,[int][Math]::Round($image.Width*$scale)); $height=[Math]::Max(1,[int][Math]::Round($image.Height*$scale))
          $bitmap=[System.Drawing.Bitmap]::new($width,$height)
          try {
            $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
            try {$graphics.Clear([System.Drawing.Color]::White); $graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $graphics.DrawImage($image,0,0,$width,$height)} finally {$graphics.Dispose()}
            $file=Join-Path $OutputDirectory "$key-$size.jpg"
            $bitmap.Save($file,$encoder,$quality)
            $variants+=@{purpose=if($size -eq 640){'catalog'}else{'detail'};file=$file;width=$width;height=$height}
          } finally {$bitmap.Dispose()}
        }
        $manifest+=@{source=$row.image_url;variants=$variants}
      } finally {$image.Dispose()}
    } finally {$stream.Dispose()}
  }
  $manifest | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 (Join-Path $OutputDirectory 'manifest.json')
} finally {$archiveFile.Dispose(); if($quality){$quality.Dispose()}}
