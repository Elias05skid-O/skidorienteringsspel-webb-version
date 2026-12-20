// The race on this device against the others in the room: the map fills the screen, the leaderboard sits at
// the top, and the ☰ menu in the corner holds what the game offers.
import { startOnlineRace } from '../race.js';
import { leaderboard, showLeaderboard } from '../leaderboard.js';
import { stateToSend } from './protocol.js';
import { ONLINE_RULES } from './rules.js';
import { displayName } from '../skiers.js';

const GO_SHOWN_SECONDS = 1.2;

/**
 * @param app the element to fill
 * @param course the loaded course
 * @param room see room.js, with the race started or about to be
 * @param countdown seconds until the start
 * @param onLeave called when the player leaves the room
 * @returns a function that stops the race
 */
export function startOnlineGame(app, course, room, countdown, onLeave) {
  app.innerHTML = `
    <div class="online-game">
      <div class="online-race"></div>
      <div class="online-board"></div>
      <div class="online-banner"></div>
    </div>`;
  const board = app.querySelector('.online-board');
  const banner = app.querySelector('.online-banner');
  const self = room.self;
  let stopped = false;
  const leave = () => {
    stop();
    room.leave();
    onLeave();
  };
  const race = startOnlineRace(app.querySelector('.online-race'), course, {
    color: self.color,
    profile: self.profile,
    menuItems: [{ label: 'Lämna rummet', action: leave }],
    resultHint: 'Väntar på de andra',
  });
  race.waitAtStart();

  const controlCount = course.layout.controls.length;
  const startAt = performance.now() + countdown * 1000;
  let shownBoard = '';
  let shownSecond = -1;
  const countdownTimer = setInterval(() => {
    const left = (startAt - performance.now()) / 1000;
    if (left <= 0) {
      race.go();
      banner.textContent = 'KÖR!';
      clearInterval(countdownTimer);
      setTimeout(() => banner.classList.add('hidden'), GO_SHOWN_SECONDS * 1000);
    } else if (Math.ceil(left) !== shownSecond) {
      shownSecond = Math.ceil(left);
      banner.textContent = String(shownSecond);
    }
  }, 50);

  const sendTimer = setInterval(() => room.sendState(stateToSend(race.status())), ONLINE_RULES.sendEveryMs);

  room.on('states', (states) => {
    if (stopped) return;
    const others = room.players.filter((p) => p.id !== room.selfId && states[p.id]);
    race.showOthers(others.map((p) => ({ position: states[p.id].position, heading: states[p.id].heading,
      color: p.color, label: displayName(p) })));
    // The leaderboard counts this device's own state as it is now, not as it was last sent.
    const players = room.players.filter((p) => p.id === room.selfId || states[p.id]);
    const stateOf = (p) => (p.id === room.selfId ? race.status() : states[p.id]);
    const html = leaderboard(players.map((p) => ({ name: displayName(p) })), players.map((p) => stateOf(p).punchTimes),
      players.map((p) => stateOf(p).raceSeconds), controlCount);
    if (html !== shownBoard) {
      shownBoard = html;
      showLeaderboard(board, html, players);
    }
  });

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(countdownTimer);
    clearInterval(sendTimer);
    race.close();
  }
  return stop;
}
