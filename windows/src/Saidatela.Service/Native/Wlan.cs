using System.Runtime.InteropServices;
using System.Text;

namespace Saidatela.Service.Native;

internal static class Wlan
{
    [DllImport("wlanapi.dll")] private static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] private static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] private static extern uint WlanQueryInterface(IntPtr handle, ref Guid id, int opcode, IntPtr reserved, out int size, out IntPtr data, out int type);
    [DllImport("wlanapi.dll")] private static extern void WlanFreeMemory(IntPtr data);
    [DllImport("wlanapi.dll")] private static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
    internal static string? Ssid()
    {
        if (WlanOpenHandle(2, IntPtr.Zero, out _, out var handle) != 0) return null;
        try
        {
            if (WlanEnumInterfaces(handle, IntPtr.Zero, out var list) != 0) return null;
            try
            {
                for (var i = 0; i < Marshal.ReadInt32(list); i++)
                {
                    var id = Marshal.PtrToStructure<Guid>(list + 8 + i * 532);
                    if (WlanQueryInterface(handle, ref id, 7, IntPtr.Zero, out var size, out var data, out _) != 0) continue;
                    try
                    {
                        if (size < 556 || Marshal.ReadInt32(data) != 1) continue;
                        var length = Marshal.ReadInt32(data + 520);
                        if (length is < 1 or > 32) continue;
                        var bytes = new byte[length];
                        Marshal.Copy(data + 524, bytes, 0, length);
                        return Encoding.UTF8.GetString(bytes);
                    }
                    finally { WlanFreeMemory(data); }
                }
            }
            finally { WlanFreeMemory(list); }
            return null;
        }
        finally { WlanCloseHandle(handle, IntPtr.Zero); }
    }
}
