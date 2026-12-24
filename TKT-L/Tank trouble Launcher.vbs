Option Explicit
Dim shell, fso, folder, rootFolder, ps1, exe, cmd

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

folder = fso.GetParentFolderName(WScript.ScriptFullName)
rootFolder = fso.GetParentFolderName(folder)
ps1 = fso.BuildPath(rootFolder, "TKT-L.ps1")

If Not fso.FileExists(ps1) Then
    MsgBox "No se encontró TKT-L.ps1 en la carpeta raíz.", vbCritical, "Tank Trouble"
    WScript.Quit 1
End If

exe = shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")
cmd = """" & exe & """ -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File """ & ps1 & """"

shell.Run cmd, 0, False