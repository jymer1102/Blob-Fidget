# Window tracker for Windows (PowerShell 5.1+, nothing to install).
# Prints one JSON line about 30 times a second:
#   {"aware":true,"down":false,"wins":[[x,y,w,h],...]}
# x/y/w/h are screen pixels. "down" is the left mouse button. "aware" says whether the
# numbers are real pixels (the app converts them to its own units).
param([int]$OwnPid = 0)

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class Tracker {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool IsProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);

  static bool aware;
  public static void Init() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
    try { aware = IsProcessDPIAware(); } catch (Exception) { aware = false; }
  }

  public static string Snapshot(uint ownPid) {
    List<string> wins = new List<string>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      try {
        if (!IsWindowVisible(h) || IsIconic(h)) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        if (pid == ownPid) return true;
        int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);   // hidden UWP / other-desktop windows
        if (cloaked != 0) return true;
        int ex = GetWindowLong(h, -20);
        if ((ex & 0x20) != 0) return true;                               // WS_EX_TRANSPARENT: click-through overlays
        StringBuilder cls = new StringBuilder(64); GetClassName(h, cls, 64);
        string c = cls.ToString();
        if (c == "Progman" || c == "WorkerW") return true;               // the desktop itself
        bool titled = GetWindowTextLength(h) > 0;
        bool menu = c == "#32768" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd";
        bool popup = (ex & 0x80) != 0 && (ex & 0x8) != 0;                // TOOLWINDOW + TOPMOST (drop-downs, flyouts)
        if (!titled && !menu && !popup) return true;
        RECT r;
        if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r);  // 9 = visible frame (no invisible resize border)
        int w = r.R - r.L, hh = r.B - r.T;
        if (w < 24 || hh < 24) return true;
        wins.Add("[" + r.L + "," + r.T + "," + w + "," + hh + "]");
      } catch (Exception) { }
      return true;
    }, IntPtr.Zero);
    bool down = (GetAsyncKeyState(0x01) & 0x8000) != 0;
    return "{\"aware\":" + (aware ? "true" : "false") + ",\"down\":" + (down ? "true" : "false") +
           ",\"wins\":[" + string.Join(",", wins.ToArray()) + "]}";
  }
}
"@

[Tracker]::Init()
$out = [Console]::Out
while ($true) {
  try {
    $out.WriteLine([Tracker]::Snapshot([uint32]$OwnPid))
    $out.Flush()
  } catch { break }   # the app closed the pipe
  Start-Sleep -Milliseconds 33
}
