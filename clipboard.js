const { execFile } = require('child_process');

// The path goes in an environment variable so that PowerShell never reads it as code.
const copyScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$picture = [System.Drawing.Image]::FromFile($env:QUICK_OPEN_PICTURE)
[System.Windows.Forms.Clipboard]::SetImage($picture)
`;

function copyPicture(picture) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', copyScript],
      { env: { ...process.env, QUICK_OPEN_PICTURE: picture }, windowsHide: true },
      (error, stdout, stderr) => (error ? reject(new Error(stderr.trim() || error.message)) : resolve())
    );
  });
}

module.exports = { copyPicture };
