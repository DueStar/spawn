/**
 * The chat's foot for a session read only (a Codex CLI tab, electron/codexLens.cjs): no composer yet — what to type
 * goes in the terminal, one click away. The words name the tool the tab runs.
 */
import React from 'react'
import { t } from '../../i18n'

export const ReadOnlyFoot: React.FC<{ tool: string; onTerminal: () => void }> = ({ tool, onTerminal }) => (
  <div className="chat-readonly" role="note">
    <span>{t('{tool} 세션은 채팅에서 읽기만 할 수 있어요. 입력은 터미널에서 해요', { tool })}</span>
    <button type="button" className="chat-readonly-go" onClick={onTerminal}>{t('터미널로 보기')}</button>
  </div>
)
