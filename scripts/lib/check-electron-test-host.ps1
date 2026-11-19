$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class ElectronTestHostToken {
    [DllImport("advapi32.dll")]
    public static extern bool IsTokenRestricted(IntPtr token);
    public static bool Restricted() {
        using (var identity = WindowsIdentity.GetCurrent()) {
            return IsTokenRestricted(identity.Token);
        }
    }
}
'@
@{ restricted = [ElectronTestHostToken]::Restricted() } | ConvertTo-Json -Compress
