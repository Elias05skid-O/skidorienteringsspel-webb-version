// What the devices in a room say to each other. The leader's device (the host) is the hub: the others (guests)
// only talk to it, and it passes on what everyone needs.
//
//   guest → host   HELLO   { version, name, profile }          asks to join
//   host → guest   WELCOME { you, code, courseId, courseName, settings, players }
//   host → guest   REFUSED { reason }                           and the connection is closed
//   host → all     PLAYERS { players }                          someone joined or left
//   guest → host   PROFILE { profile?, name? }                  the guest chose a skier or a name (Välj spelare)
//   host → all     START   { countdown, gadgetControls, spares } the race starts in countdown seconds;
//                                                                 gadgetControls: the controls that give gadgets;
//                                                                 spares: where the spare equipment is ([{ x, y }])
//   host → all     NEW_GAME {}                                  back to the waiting room; the leader chooses a course
//   host → all     COURSE  { courseId, courseName, settings }   the course and settings for the next race
//   guest → host   STATE   { state }                            where the guest's skier is
//   host → all     STATES  { states: { playerId: state } }      where everyone is
//   guest → host   EVENT   { to, event }                        something for another player, such as a gadget
//   host → guest   EVENT   { from, event }                      to: a player's id, or 'all' for everyone else
//                  events: { type: 'gadget', gadget }            a gadget that hits the player
//                          { type: 'mark', id, kind, points }    more of a line a gadget leaves (marks.js)
//   host → all     CLOSED  { reason }                           the leader left: the room is gone
//
// Everything that comes from another device is checked here before the game uses it.
import { profileFromData } from '../profile.js';
import { GAME_SPEEDS } from '../gameSpeed.js';

/** Raised when the messages change so that older versions of the page cannot play with newer ones. */
export const PROTOCOL_VERSION = 6;

export const Msg = Object.freeze({
  HELLO: 'hello', WELCOME: 'welcome', REFUSED: 'refused', PLAYERS: 'players', START: 'start',
  STATE: 'state', STATES: 'states', CLOSED: 'closed', PROFILE: 'profile', EVENT: 'event',
  NEW_GAME: 'new-game', COURSE: 'course',
});

/**
 * How the leader set up the race: with gadgets or not, the game speed (a key of GAME_SPEEDS) and whether the
 * map is mirrored.
 */
export const DEFAULT_SETTINGS = Object.freeze({ gadgets: false, speed: 'normal', mirror: false });

/** What else the leader says at the start: { gadgetControls: [control indexes], spares: [{ x, y }] }. */
export function cleanStartInfo(data) {
  const list = isObject(data) && Array.isArray(data.gadgetControls) ? data.gadgetControls : [];
  const spares = isObject(data) && Array.isArray(data.spares) ? data.spares : [];
  return {
    gadgetControls: list.slice(0, 100).filter((i) => Number.isInteger(i) && i >= 0 && i < 1000),
    spares: spares.slice(0, 10).filter((p) => isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({ x: p.x, y: p.y })),
  };
}

export function cleanSettings(data) {
  const given = isObject(data) ? data : {};
  return {
    gadgets: given.gadgets === true,
    speed: Object.hasOwn(GAME_SPEEDS, given.speed) ? given.speed : DEFAULT_SETTINGS.speed,
    mirror: given.mirror === true,
  };
}

/** The most an event (see EVENT) may be, as JSON. */
const MAX_EVENT_LENGTH = 2000;

/** An event for another player: a plain object with a type, not too big; or null. */
export function cleanEvent(event) {
  if (!isObject(event) || typeof event.type !== 'string') return null;
  try {
    return JSON.stringify(event).length <= MAX_EVENT_LENGTH ? JSON.parse(JSON.stringify(event)) : null;
  } catch {
    return null;
  }
}

const NAME_LENGTH = 16;
const MAX_PUNCHES = 200;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A player's name: trimmed and short, never empty. */
export function cleanName(name) {
  const clean = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH) : '';
  return clean || 'Okänd';
}

/** A message from another device, or null if it is not one. */
export function readMessage(data) {
  return isObject(data) && typeof data.type === 'string' ? data : null;
}

/** A player as sent to the others: { id, name, color, profile }. */
export function cleanPlayer(data) {
  if (!isObject(data) || typeof data.id !== 'string') return null;
  const color = Array.isArray(data.color) && data.color.length === 3 && data.color.every(isNumber)
    ? data.color.map((c) => Math.max(0, Math.min(255, Math.round(c)))) : [120, 120, 120];
  return { id: data.id.slice(0, 20), name: cleanName(data.name), color, profile: profileFromData(data.profile) };
}

export function cleanPlayers(list) {
  return Array.isArray(list) ? list.slice(0, 50).map(cleanPlayer).filter(Boolean) : [];
}

/**
 * Where a skier is: { position: { x, y }, heading, punchTimes, raceSeconds, finished }, or null if the data is
 * not that.
 */
export function cleanState(data) {
  if (!isObject(data) || !isObject(data.position)) return null;
  const { x, y } = data.position;
  if (!isNumber(x) || !isNumber(y)) return null;
  return {
    position: { x, y },
    heading: isNumber(data.heading) ? data.heading : 0,
    punchTimes: Array.isArray(data.punchTimes) ? data.punchTimes.slice(0, MAX_PUNCHES).filter(isNumber) : [],
    raceSeconds: isNumber(data.raceSeconds) ? data.raceSeconds : 0,
    finished: data.finished === true,
  };
}

/** A skier's state as little data to send. */
export function stateToSend(status) {
  return {
    position: { x: Math.round(status.position.x * 10) / 10, y: Math.round(status.position.y * 10) / 10 },
    heading: Math.round(status.heading * 1000) / 1000,
    punchTimes: status.punchTimes,
    raceSeconds: Math.round(status.raceSeconds * 10) / 10,
    finished: status.finished,
  };
}
