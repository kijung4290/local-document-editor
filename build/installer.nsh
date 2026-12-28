; 마크다운 파일을 더블클릭하거나 [연결 프로그램]에서 골라 일잘랩오피스로 열 수 있게 등록합니다.
; 기본 앱은 확장자의 연결이 비어 있거나 이미 지워진 프로그램을 가리킬 때만 바꿉니다. 사용자가 Windows에서 고른 앱은 이 값보다 앞섭니다.
!ifndef PARK_MARKDOWN
  !define PARK_MARKDOWN "LocalDocs.Markdown"
!endif

!macro parkAssociate EXT
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${PARK_MARKDOWN}"
  ReadRegStr $R0 HKCR ".${EXT}" ""
  StrCpy $R1 ""
  ${if} $R0 != ""
    EnumRegKey $R1 HKCR "$R0\shell" 0
  ${endif}
  ${if} $R1 == ""
    WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" "${PARK_MARKDOWN}"
  ${endif}
!macroend

!macro parkForget EXT
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${PARK_MARKDOWN}"
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${if} $R0 == "${PARK_MARKDOWN}"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${endif}
!macroend

!macro parkRegisterMarkdown
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PARK_MARKDOWN}" "" "마크다운 문서"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PARK_MARKDOWN}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PARK_MARKDOWN}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customInstall
  !insertmacro parkRegisterMarkdown
  !insertmacro parkAssociate "md"
  !insertmacro parkAssociate "markdown"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; 업데이트할 때도 옛 버전의 제거 과정이 돌기 때문에, 정말 지울 때만 등록을 없앱니다.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro parkForget "md"
    !insertmacro parkForget "markdown"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${PARK_MARKDOWN}"
  ${endif}
!macroend
