' Starts J.F.D.I. sync with no window, writing what it does to data\sync.log. Used at sign-in.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder(dir & "\data")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run "cmd /c node """ & dir & "\jfdi-sync.mjs"" >> """ & dir & "\data\sync.log"" 2>&1", 0, False
