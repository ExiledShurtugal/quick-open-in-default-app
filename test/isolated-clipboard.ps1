# Copies QO_TEST_PICTURE with clipboard.js and writes what the clipboard then holds to QO_TEST_OUTPUT.
# Each Windows window station has its own clipboard, so the copy runs in a new one and the user's clipboard is not replaced.
param([switch]$Inside)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class Station {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct StartupInfo {
    public int size; public string reserved, desktop, title;
    public int x, y, width, height, columns, rows, fill, flags; public short show, reservedSize;
    public IntPtr reservedData, input, output, error;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct ProcessInfo { public IntPtr process, thread; public int processId, threadId; }

  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr CreateWindowStation(string name, int flags, int access, IntPtr security);
  [DllImport("user32.dll", SetLastError = true)]
  static extern bool SetProcessWindowStation(IntPtr station);
  [DllImport("user32.dll")]
  static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, int access, IntPtr security);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder info, int size, out int needed);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool CreateProcess(string program, StringBuilder command, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, int flags, IntPtr environment, string folder, ref StartupInfo startup, out ProcessInfo info);
  [DllImport("kernel32.dll")]
  static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

  static void Check(bool ok) { if (!ok) throw new Win32Exception(); }

  static string NameOf(IntPtr station) {
    int needed; var name = new StringBuilder(256);
    Check(GetUserObjectInformation(station, 2, name, 512, out needed));
    return name.ToString();
  }

  public static string Current() { return NameOf(GetProcessWindowStation()); }

  public static void RunInNew(string command) {
    IntPtr own = GetProcessWindowStation(), station = CreateWindowStation(null, 0, 0x37F, IntPtr.Zero);
    Check(station != IntPtr.Zero);
    Check(SetProcessWindowStation(station));
    try { Check(CreateDesktop("Default", IntPtr.Zero, IntPtr.Zero, 0, 0x1FF, IntPtr.Zero) != IntPtr.Zero); }
    finally { SetProcessWindowStation(own); }

    var startup = new StartupInfo { desktop = NameOf(station) + "\\Default" };
    startup.size = Marshal.SizeOf(startup);
    ProcessInfo info;
    Check(CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref startup, out info));
    if (WaitForSingleObject(info.process, 30000) != 0) throw new TimeoutException();
  }
}
'@

if (-not $Inside) {
  [Station]::RunInNew("powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Inside")
  return
}

try {
  if ([Station]::Current() -eq 'WinSta0') { throw 'This is the clipboard of the user.' }
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  # Windows gives every new station of this session the same name, so another run may have left its picture here.
  [System.Windows.Forms.Clipboard]::Clear()
  node -e "require(process.env.QO_TEST_CLIPBOARD_JS).copyPicture(process.env.QO_TEST_PICTURE)"
  $picture = [System.Windows.Forms.Clipboard]::GetImage()
  $result = if ($picture) { "$($picture.Width)x$($picture.Height) $($picture.GetPixel(1, 1).Name)" } else { 'no picture' }
} catch {
  $result = "failed: $_"
}
[IO.File]::WriteAllText($env:QO_TEST_OUTPUT, $result)
