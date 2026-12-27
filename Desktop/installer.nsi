Unicode true
!include MUI2.nsh
Name "Poster Studio Local"
OutFile "..\dist\PosterStudioLocal-${VERSION}-Windows-x64-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Poster Studio Local"
RequestExecutionLevel user
SetCompressor zlib
!define MUI_ICON "branding\Poster.ico"
!define MUI_UNICON "branding\Poster.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PosterStudioLocalDesktop"
Section
  SetOutPath "$INSTDIR"
  File /r ".cache\win32\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfSilent done
  CreateShortcut "$SMPROGRAMS\Poster Studio Local.lnk" "$INSTDIR\PosterStudioLocal.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Poster Studio Local"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  done:
SectionEnd
Section "Uninstall"
  !include ".cache\remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  IfSilent done
  Delete "$SMPROGRAMS\Poster Studio Local.lnk"
  DeleteRegKey HKCU "${KEY}"
  done:
SectionEnd
