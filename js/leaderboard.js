// The leaderboard in the races with several players, wherever they play.
import { formatTime, escapeHtml } from './format.js';

/**
 * The leaderboard: the latest control anyone has reached, who was there first with their time, and how far
 * behind the others were there. Those not there yet are behind by at least the time since the first one was
 * there, shown with "…". As MultiplayerRace.leaderboard in the Mac game.
 * @param players [{ name }]
 * @param punches each player's race time at each control reached, and at the finish last
 * @param clocks each player's race clock now
 * @param controlCount how many controls the course has, not counting the finish
 * @returns the leaderboard as HTML
 */
export function leaderboard(players, punches, clocks, controlCount) {
  const latest = Math.max(0, ...punches.map((p) => p.length));
  if (latest === 0) return '<b>Mot kontroll 1</b> – ingen är framme än';
  const index = latest - 1;
  const there = [];
  const notThere = [];
  players.forEach((_, i) => (punches[i].length >= latest ? there : notThere).push(i));
  there.sort((a, b) => punches[a][index] - punches[b][index]);
  notThere.sort((a, b) => punches[b].length - punches[a].length);
  const first = punches[there[0]][index];
  const name = (i, place) => `<b data-player="${i}">${place}. ${escapeHtml(players[i].name)}</b>`;
  const parts = [`<b>${latest > controlCount ? 'Mål' : `Kontroll ${latest}`}</b>`];
  let place = 1;
  for (const i of there) {
    const time = punches[i][index];
    parts.push(`${name(i, place)} ${place === 1 ? formatTime(time) : '+' + formatTime(time - first)}`);
    place++;
  }
  for (const i of notThere) {
    parts.push(`${name(i, place)} <span class="behind">+${formatTime(Math.max(0, clocks[i] - first))} …</span>`);
    place++;
  }
  return parts.map((p) => `<span class="board-part">${p}</span>`).join('');
}

/**
 * Shows a leaderboard in an element, with each player's name in their colour. The colours are set here and not
 * in the HTML: the page's security rules forbid styles written there.
 * @param players [{ color: [r, g, b] }], in the same order as to leaderboard()
 */
export function showLeaderboard(element, html, players) {
  element.innerHTML = html;
  element.querySelectorAll('[data-player]').forEach((el) => {
    const c = players[Number(el.dataset.player)]?.color;
    if (c) el.style.color = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  });
}
