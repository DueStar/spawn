/** Translations for the session board (src/deck/) and its marks in the main window: the Korean text is the key
 *  (src/i18n.ts). Only words the app's other files do not already have (locales/index.ts). */
const en: Record<string, string> = {
  '세션 보드': 'Session board',
  '배치': 'Layout',
  '세션 수와 창 모양에 맞춰 나눠요': 'Fits the sessions to the window’s shape',
  '한 줄로 세워요': 'One column',
  '두 줄로 나눠요': 'Two columns',
  '세 줄로 나눠요': 'Three columns',
  '보드 닫기': 'Close the board',
  '보드 닫기: 세션은 모두 메인 창으로 돌아가요': 'Close the board: every session goes back to the main window',
  '메인 창으로': 'Back to the main window',
  '끌어서 메인 창에 놓으면 돌아가요': 'Drag onto the main window to send it back',
  '메인 창에서 세션 제목 줄을 끌어 창 밖에 놓으면 여기에 떠요': 'Drag a session’s title row out of the main window to float it here',
  '보드': 'Board',
  '세션 보드에 떠 있어요. 누르면 보드가 앞으로 와요': 'Floating on the session board. Click to bring the board forward',
  '모든 세션이 세션 보드에 떠 있어요': 'Every session is floating on the session board',
  '세션 보드 보기': 'Show the session board',
}

const ja: Record<string, string> = {
  '세션 보드': 'セッションボード',
  '배치': '配置',
  '세션 수와 창 모양에 맞춰 나눠요': 'セッション数と窓の形に合わせて並べます',
  '한 줄로 세워요': '1列に並べます',
  '두 줄로 나눠요': '2列に分けます',
  '세 줄로 나눠요': '3列に分けます',
  '보드 닫기': 'ボードを閉じる',
  '보드 닫기: 세션은 모두 메인 창으로 돌아가요': 'ボードを閉じる: セッションはすべてメインウィンドウに戻ります',
  '메인 창으로': 'メインウィンドウへ',
  '끌어서 메인 창에 놓으면 돌아가요': 'メインウィンドウにドラッグすると戻ります',
  '메인 창에서 세션 제목 줄을 끌어 창 밖에 놓으면 여기에 떠요': 'メインウィンドウでセッションのタイトル行を窓の外へドラッグすると、ここに浮かびます',
  '보드': 'ボード',
  '세션 보드에 떠 있어요. 누르면 보드가 앞으로 와요': 'セッションボードに浮かんでいます。クリックでボードを前面に',
  '모든 세션이 세션 보드에 떠 있어요': 'すべてのセッションがセッションボードに浮かんでいます',
  '세션 보드 보기': 'セッションボードを表示',
}

export default { en, ja }
