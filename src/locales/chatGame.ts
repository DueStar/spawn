/**
 * The chat view's words that speak of the game: the turn summary's step count and the wild Pokémon met in
 * the flow. Kept apart from src/locales/chat.ts, whose words can all show in 업무 모드: these are used only by parts
 * drawn outside it (tests/work-mode.test.ts checks where each is used). The Korean text is the key (src/i18n.ts).
 */
const en: Record<string, string> = {
  // the turn summary's steps (src/components/chat/TurnFoot.tsx)
  '{n}걸음': '{n} steps',
  // (the turn summary's count: its own sense, so 도감 and 박스 keep release 1.4.0's words)
  '{n}걸음#chat': '{n} {n|step|steps}',
  '이 턴 동안 {name}{iga} 걸은 걸음': 'Steps {name} took this turn',
  // a wild Pokémon met in the flow (src/components/chat/WildRow.tsx)
  '야생의 {name}{iga} 나타났다': 'A wild {name} appeared',
  '잡았다': 'Caught',
  '놓쳤다': 'Got away',
  '새로 등록': 'New entry',
  '색이 다른': 'Shiny',
  // the wild battle scene (src/chat/battleText.ts): the games' own turns of phrase
  '가랏! {name}!': 'Go! {name}!',
  '{name}의 {move}!': '{name} used {move}!',
  '효과는 굉장했다!': "It's super effective!",
  '{name}에게 {n}% 피해': '{name} lost {n}% HP',
  '{name}{eun} 꿋꿋이 버텼다': '{name} held on',
  '효과가 별로인 것 같다…': "It's not very effective…",
  '효과가 없는 것 같다…': 'It had no effect…',
  '급소에 맞았다!': 'A critical hit!',
  '공격은 빗나갔다!': 'The attack missed!',
  '딸깍…': 'Click…',
  '신난다! {name}{eul} 붙잡았다!': 'Gotcha! {name} was caught!',
  '아앗! 볼에서 나와버렸다!': 'Oh no! It broke free!',
  '{name}{iga} 도망쳤다!': 'The wild {name} fled!',
  '{name}{eul} 던졌다!': 'Threw a {name}!',
  '전투 보기': 'Show the battle',
  '보조': 'Sub-agent',
  '보조 에이전트의 포켓몬이 만남': "met by a sub-agent's Pokémon",
}

const ja: Record<string, string> = {
  '{n}걸음': '{n}歩',
  '{n}걸음#chat': '{n}歩',
  '이 턴 동안 {name}{iga} 걸은 걸음': 'このターンに{name}が歩いた歩数',
  '야생의 {name}{iga} 나타났다': '野生の{name}が現れた',
  '잡았다': '捕まえた',
  '놓쳤다': '逃げられた',
  '새로 등록': '新規登録',
  '색이 다른': '色違い',
  '가랏! {name}!': 'ゆけっ! {name}!',
  '{name}의 {move}!': '{name}の {move}!',
  '효과는 굉장했다!': '効果は ばつぐんだ!',
  '{name}에게 {n}% 피해': '{name}に {n}% のダメージ',
  '{name}{eun} 꿋꿋이 버텼다': '{name}は もちこたえた',
  '효과가 별로인 것 같다…': '効果は いまひとつのようだ…',
  '효과가 없는 것 같다…': '効果は ないようだ…',
  '급소에 맞았다!': '急所に 当たった!',
  '공격은 빗나갔다!': 'こうげきは はずれた!',
  '딸깍…': 'カチッ…',
  '신난다! {name}{eul} 붙잡았다!': 'やったー! {name}を つかまえたぞ!',
  '아앗! 볼에서 나와버렸다!': 'ああっ! ボールから でてきてしまった!',
  '{name}{iga} 도망쳤다!': '野生の{name}は にげだした!',
  '{name}{eul} 던졌다!': '{name}を なげた!',
  '전투 보기': 'バトルを見る',
  '보조': 'サブ',
  '보조 에이전트의 포켓몬이 만남': 'サブエージェントのポケモンが遭遇',
}

export default { en, ja }
