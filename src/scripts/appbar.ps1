param (
    [string]$Action,
    [string]$Side,
    [int]$Width,
    [long]$Handle,
    [int]$ScreenX = 0,
    [int]$ScreenY = 0,
    [int]$ScreenWidth = 0,
    [int]$ScreenHeight = 0
)

$definition = @'
using System;
using System.Runtime.InteropServices;

public class AppBar {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int left;
        public int top;
        public int right;
        public int bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct APPBARDATA {
        public int cbSize;
        public IntPtr hWnd;
        public int uCallbackMessage;
        public int uEdge;
        public RECT rc;
        public IntPtr lParam;
    }

    [DllImport("shell32.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern IntPtr SHAppBarMessage(int dwMessage, ref APPBARDATA pData);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern int RegisterWindowMessage(string lpString);

    public const int ABM_NEW = 0x00000000;
    public const int ABM_REMOVE = 0x00000001;
    public const int ABM_QUERYPOS = 0x00000002;
    public const int ABM_SETPOS = 0x00000003;
    
    public const int ABE_LEFT = 0;
    public const int ABE_TOP = 1;
    public const int ABE_RIGHT = 2;
    public const int ABE_BOTTOM = 3;

    public static string Register(long hwnd, int edge, int width, int screenX, int screenY, int screenWidth, int screenHeight) {
        try {
            SetProcessDPIAware();

            APPBARDATA abd = new APPBARDATA();
            abd.cbSize = Marshal.SizeOf(abd);
            abd.hWnd = (IntPtr)hwnd;
            abd.uEdge = edge;
            abd.uCallbackMessage = RegisterWindowMessage("QuickNotesAppBarMessage");

            // Register the AppBar
            if (SHAppBarMessage(ABM_NEW, ref abd) == IntPtr.Zero) {
                return "Error: ABM_NEW failed";
            }

            // Set Position using provided screen coordinates
            return SetPos(hwnd, edge, width, screenX, screenY, screenWidth, screenHeight);
        } catch (Exception ex) {
            return "Error: " + ex.Message;
        }
    }

    public static string SetPos(long hwnd, int edge, int width, int screenX, int screenY, int screenWidth, int screenHeight) {
        try {
            SetProcessDPIAware();

            APPBARDATA abd = new APPBARDATA();
            abd.cbSize = Marshal.SizeOf(abd);
            abd.hWnd = (IntPtr)hwnd;
            abd.uEdge = edge;

            // Calculate the proposed position from the full monitor bounds.
            if (edge == ABE_LEFT) {
                abd.rc.left = screenX;
                abd.rc.right = screenX + width;
                abd.rc.top = screenY;
                abd.rc.bottom = screenY + screenHeight;
            } else { // RIGHT
                abd.rc.left = screenX + screenWidth - width;
                abd.rc.right = screenX + screenWidth;
                abd.rc.top = screenY;
                abd.rc.bottom = screenY + screenHeight;
            }

            // Query position - Windows will adjust to avoid taskbars and other appbars
            SHAppBarMessage(ABM_QUERYPOS, ref abd);

            // After QueryPos, Windows may have adjusted top/bottom to avoid taskbar
            // We preserve those adjustments and only adjust the width (left/right)
            if (edge == ABE_LEFT) {
                // Keep the left position from QueryPos, adjust right for width
                int currentLeft = abd.rc.left;
                abd.rc.right = currentLeft + width;
            } else { // RIGHT
                // Keep the right position from QueryPos, adjust left for width
                int currentRight = abd.rc.right;
                abd.rc.left = currentRight - width;
            }

            // Set the final position
            SHAppBarMessage(ABM_SETPOS, ref abd);

            return String.Format(
                "Success|{0}|{1}|{2}|{3}",
                abd.rc.left,
                abd.rc.top,
                abd.rc.right,
                abd.rc.bottom
            );
        } catch (Exception ex) {
            return "Error: " + ex.Message;
        }
    }

    public static string Unregister(long hwnd) {
        try {
            APPBARDATA abd = new APPBARDATA();
            abd.cbSize = Marshal.SizeOf(abd);
            abd.hWnd = (IntPtr)hwnd;
            SHAppBarMessage(ABM_REMOVE, ref abd);
            return "Success";
        } catch (Exception ex) {
            return "Error: " + ex.Message;
        }
    }
}
'@

try {
    Add-Type -TypeDefinition $definition -ErrorAction Stop
} catch {
    Write-Error $_
    exit 1
}

$edge = if ($Side -eq "left") { 0 } else { 2 }

if ($Action -eq "register") {
    $res = [AppBar]::Register($Handle, $edge, $Width, $ScreenX, $ScreenY, $ScreenWidth, $ScreenHeight)
    Write-Output $res
} elseif ($Action -eq "setpos") {
    $res = [AppBar]::SetPos($Handle, $edge, $Width, $ScreenX, $ScreenY, $ScreenWidth, $ScreenHeight)
    Write-Output $res
} elseif ($Action -eq "unregister") {
    $res = [AppBar]::Unregister($Handle)
    Write-Output $res
}
