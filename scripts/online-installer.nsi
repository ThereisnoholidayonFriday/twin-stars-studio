; Native bootstrapper. Never touch the installed application before verification.
Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
Name "Twin Stars Studio 联网安装"
OutFile "${OUT_FILE}"
Icon "${APP_ICON}"
VIProductVersion "${NUMERIC_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "Twin Stars Studio 联网安装"
VIAddVersionKey /LANG=2052 "FileDescription" "下载并校验完整安装包后安装"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Twin Stars Studio"
!addplugindir /x86-unicode "${PLUGIN_DIR}"
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "${STDUTILS}"
!define MUI_ICON "${APP_ICON}"
!define MUI_WELCOMEPAGE_TITLE "安装 Twin Stars Studio ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "此安装器需要联网下载约 ${PAYLOAD_MB} MB 的完整程序。$\r$\n$\r$\n下载完成并通过校验后，将打开完整安装向导，选择安装位置。所有现有功能保留。$\r$\n$\r$\n下载失败或校验失败不会启动安装，也不会修改已安装的软件。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
AutoCloseWindow true
ShowInstDetails show
Var payload
Var parameters
Var result
Section "下载并安装"
  InitPluginsDir
  StrCpy $payload "$PLUGINSDIR\Twin-Stars-Verified-Setup.exe"
  ${GetParameters} $parameters
  DetailPrint "正在下载完整程序（约 ${PAYLOAD_MB} MB）…"
  download:
  ${If} ${Silent}
    inetc::get /SILENT /CONNECTTIMEOUT 30 /RECEIVETIMEOUT 30 /USERAGENT "TwinStarsInstaller" "${PAYLOAD_URL}" "$payload" /END
  ${Else}
    inetc::get /CONNECTTIMEOUT 30 /RECEIVETIMEOUT 30 /USERAGENT "TwinStarsInstaller" /RESUME "重试下载 / Retry download" "${PAYLOAD_URL}" "$payload" /END
  ${EndIf}
  Pop $result
  ${If} $result != "OK"
    ${If} $result != "Cancelled"
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "下载失败：$result。请检查网络，或下载完整离线安装包。已安装的软件未修改。" /SD IDCANCEL IDRETRY download
    ${EndIf}
    SetErrorLevel 2
    Quit
  ${EndIf}
  DetailPrint "正在校验下载文件…"
  ${StdUtils.HashFile} $result "SHA2-512" "$payload"
  ${If} $result != "${PAYLOAD_SHA512}"
    Delete "$payload"
    MessageBox MB_OK|MB_ICONSTOP "文件校验失败，已停止安装。请重新下载。已安装的软件未修改。" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
  ; Internal acceptance mode verifies the real download without executing setup.
  ClearErrors
  ${GetOptions} $parameters "/VERIFYONLY" $result
  ${IfNot} ${Errors}
    DetailPrint "下载与校验通过（仅验收，未安装）。"
    SetErrorLevel 0
    Quit
  ${EndIf}
  DetailPrint "校验通过，正在打开完整安装向导…"
  ClearErrors
  ExecWait '"$payload" $parameters' $result
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "无法启动安装程序。请重新运行或使用完整离线安装包。" /SD IDOK
    SetErrorLevel 4
    Quit
  ${EndIf}
  SetErrorLevel $result
SectionEnd
