// A room: the players who race together on their own devices. The leader creates it and gets a code; the
// others join with the code. HostRoom (on the leader's device) and GuestRoom (on the others) look the same to
// the screens:
//
//   room.code, room.selfId, room.isHost, room.courseId, room.courseName, room.settings, room.players, room.self
//   room.on('players' | 'start' | 'states' | 'closed' | 'event' | 'newGame' | 'course', callback) → stop listening
//   room.start(info)      only the leader: starts the race for everyone ({ gadgetControls }, see protocol.js);
//                         arrives as room.on('start', (countdown, info) => …)
//   room.newGame()        only the leader: ends the race, everyone back to the waiting room
//   room.setCourse(c, s)  only the leader: the course { id, name } and settings for the next race
//   room.sendState(state) where this device's skier is
//   room.chooseProfile(p) the skier this player plays (Välj spelare); STANDARD_PROFILE for none
//   room.chooseName(n)    this player's name (Välj spelare)
//   room.sendEvent(to, e) something for another player (to: an id or 'all'), such as a gadget;
//                         it arrives there as room.on('event', (fromId, event) => …)
//   room.leave()
import { Msg, PROTOCOL_VERSION, readMessage, cleanName, cleanPlayers, cleanState, cleanEvent,
  cleanSettings, DEFAULT_SETTINGS, cleanStartInfo } from './protocol.js';
import { ONLINE_RULES } from './rules.js';
import { PLAYER_COLORS } from '../playerColors.js';
import { STANDARD_PROFILE, profileToData, profileFromData } from '../profile.js';
import { NetError } from '../net/netError.js';

/** Letters and digits that cannot be mistaken for each other (no O/0, I/1/L). */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const CODE_TRIES = 5;
const ANSWER_SECONDS = 10;

export function newRoomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
  return code;
}

/** A code as typed by someone: capitals, only the allowed characters. */
export function cleanRoomCode(text) {
  return String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

export const isRoomCode = (code) => code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c));

class Room {
  constructor() {
    this.listeners = new Map();
    this.players = [];
    this.states = {};
    this.started = false;
  }

  /** Listens to an event; returns a function that stops listening. */
  on(event, callback) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(callback);
    return () => {
      const list = this.listeners.get(event);
      if (list.includes(callback)) list.splice(list.indexOf(callback), 1);
    };
  }

  emit(event, ...args) {
    for (const callback of [...(this.listeners.get(event) ?? [])]) callback(...args);
  }

  /** This device's player. */
  get self() {
    return this.players.find((p) => p.id === this.selfId);
  }
}

export class HostRoom extends Room {
  /**
   * Creates a room with a new code.
   * @param transport see net/transport.js
   * @param me { name, profile }
   * @param course { id, name }
   * @param settings see DEFAULT_SETTINGS
   */
  static async create(transport, me, course, settings = DEFAULT_SETTINGS) {
    for (let i = 0; ; i++) {
      const code = newRoomCode();
      try {
        return new HostRoom(await transport.host(code), code, me, course, settings);
      } catch (e) {
        if (!(e instanceof NetError && e.kind === 'taken') || i + 1 >= CODE_TRIES) throw e;
      }
    }
  }

  constructor(endpoint, code, me, course, settings) {
    super();
    this.endpoint = endpoint;
    this.code = code;
    this.isHost = true;
    this.selfId = 'host';
    this.courseId = course.id;
    this.courseName = course.name;
    this.settings = cleanSettings(settings);
    this.connections = new Map();
    this.nextId = 1;
    this.players = [{ id: 'host', name: cleanName(me.name), color: PLAYER_COLORS[0], profile: me.profile ?? STANDARD_PROFILE }];
    endpoint.onConnect((conn) => this.greet(conn));
  }

  greet(conn) {
    let id = null;
    conn.onMessage((data) => {
      const message = readMessage(data);
      if (!message) return;
      if (!id && message.type === Msg.HELLO) id = this.admit(conn, message);
      else if (id && message.type === Msg.STATE) {
        const state = cleanState(message.state);
        if (state) this.states[id] = state;
      } else if (id && message.type === Msg.PROFILE) {
        if (message.profile !== undefined) this.setProfile(id, profileFromData(message.profile));
        if (typeof message.name === 'string') this.setName(id, message.name);
      } else if (id && message.type === Msg.EVENT) {
        const event = cleanEvent(message.event);
        if (event) this.deliver(id, String(message.to), event);
      }
    });
    conn.onClose(() => {
      if (id) this.remove(id);
    });
  }

  /** Lets a new player in, or says why not. Returns the player's id, or null. */
  admit(conn, hello) {
    const reason = hello.version !== PROTOCOL_VERSION ? 'Ladda om sidan: ni har olika versioner av spelet.'
      : this.started ? 'Loppet har redan startat.'
        : this.players.length >= ONLINE_RULES.maxPlayers ? 'Rummet är fullt.' : null;
    if (reason) {
      conn.send({ type: Msg.REFUSED, reason });
      setTimeout(() => conn.close(), 500);
      return null;
    }
    const id = `p${this.nextId++}`;
    const used = new Set(this.players.map((p) => p.color.join()));
    const color = PLAYER_COLORS.find((c) => !used.has(c.join())) ?? PLAYER_COLORS[0];
    this.players.push({ id, name: cleanName(hello.name), color, profile: profileFromData(hello.profile) });
    this.connections.set(id, conn);
    conn.send({ type: Msg.WELCOME, you: id, code: this.code, courseId: this.courseId, courseName: this.courseName,
      settings: this.settings, players: this.playersToSend() });
    this.playersChanged();
    return id;
  }

  remove(id) {
    this.connections.delete(id);
    this.players = this.players.filter((p) => p.id !== id);
    delete this.states[id];
    this.playersChanged();
  }

  playersToSend() {
    return this.players.map((p) => ({ ...p, profile: profileToData(p.profile) }));
  }

  playersChanged() {
    this.broadcast({ type: Msg.PLAYERS, players: this.playersToSend() });
    this.emit('players', this.players);
  }

  broadcast(message) {
    for (const conn of this.connections.values()) conn.send(message);
  }

  setProfile(id, profile) {
    const player = this.players.find((p) => p.id === id);
    if (!player) return;
    player.profile = profile;
    this.playersChanged();
  }

  chooseProfile(profile) {
    this.setProfile(this.selfId, profile);
  }

  setName(id, name) {
    const player = this.players.find((p) => p.id === id);
    if (!player) return;
    player.name = cleanName(name);
    this.playersChanged();
  }

  chooseName(name) {
    this.setName(this.selfId, name);
  }

  /** Passes an event on: to one player, or to everyone but the sender. */
  deliver(from, to, event) {
    const message = { type: Msg.EVENT, from, event };
    for (const [id, conn] of this.connections) {
      if (id !== from && (to === 'all' || to === id)) conn.send(message);
    }
    if (from !== this.selfId && (to === 'all' || to === this.selfId)) this.emit('event', from, event);
  }

  sendEvent(to, event) {
    const clean = cleanEvent(event);
    if (clean) this.deliver(this.selfId, to, clean);
  }

  start(info = {}) {
    if (this.started) return;
    this.started = true;
    const clean = cleanStartInfo(info);
    this.broadcast({ type: Msg.START, countdown: ONLINE_RULES.countdownSeconds, ...clean });
    this.emit('start', ONLINE_RULES.countdownSeconds, clean);
  }

  newGame() {
    this.started = false;
    this.states = {};
    this.broadcast({ type: Msg.NEW_GAME });
    this.emit('newGame');
  }

  setCourse(course, settings) {
    this.courseId = course.id;
    this.courseName = course.name;
    this.settings = cleanSettings(settings);
    this.broadcast({ type: Msg.COURSE, courseId: this.courseId, courseName: this.courseName, settings: this.settings });
    this.emit('course');
  }

  /** The leader's own state; everyone's states go out with it. */
  sendState(state) {
    this.states.host = state;
    this.broadcast({ type: Msg.STATES, states: this.states });
    this.emit('states', this.states);
  }

  leave() {
    this.broadcast({ type: Msg.CLOSED, reason: 'Ledaren lämnade rummet.' });
    setTimeout(() => {
      for (const conn of this.connections.values()) conn.close();
      this.endpoint.close();
    }, 300);
  }
}

export class GuestRoom extends Room {
  /**
   * Joins the room with the code.
   * @param transport see net/transport.js
   * @param me { name, profile }
   */
  static async join(transport, code, me) {
    const conn = await transport.join(code);
    const welcome = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new NetError('network', 'Ledaren svarade inte.')), ANSWER_SECONDS * 1000);
      conn.onMessage((data) => {
        const message = readMessage(data);
        if (message?.type === Msg.WELCOME) resolve(message);
        else if (message?.type === Msg.REFUSED) reject(new NetError('refused', String(message.reason ?? 'Kom inte in.')));
        else return;
        clearTimeout(timer);
      });
      conn.send({ type: Msg.HELLO, version: PROTOCOL_VERSION, name: cleanName(me.name),
        profile: profileToData(me.profile ?? STANDARD_PROFILE) });
    }).catch((e) => {
      conn.close();
      throw e;
    });
    return new GuestRoom(conn, welcome);
  }

  constructor(conn, welcome) {
    super();
    this.conn = conn;
    this.isHost = false;
    this.left = false;
    this.selfId = String(welcome.you);
    this.code = String(welcome.code);
    this.courseId = String(welcome.courseId);
    this.courseName = String(welcome.courseName ?? '');
    this.settings = cleanSettings(welcome.settings);
    this.players = cleanPlayers(welcome.players);
    conn.onMessage((data) => this.receive(readMessage(data)));
    conn.onClose(() => this.close('Tappade kontakten med ledaren.'));
  }

  receive(message) {
    switch (message?.type) {
      case Msg.PLAYERS:
        this.players = cleanPlayers(message.players);
        this.emit('players', this.players);
        break;
      case Msg.START:
        if (this.started) break;
        this.started = true;
        this.emit('start', Number.isFinite(message.countdown) ? Math.min(10, Math.max(0, message.countdown)) : 3,
          cleanStartInfo(message));
        break;
      case Msg.STATES:
        this.states = {};
        if (message.states && typeof message.states === 'object') {
          for (const [id, state] of Object.entries(message.states)) {
            const clean = cleanState(state);
            if (clean) this.states[id] = clean;
          }
        }
        this.emit('states', this.states);
        break;
      case Msg.CLOSED:
        this.close(String(message.reason ?? 'Rummet stängdes.'));
        break;
      case Msg.NEW_GAME:
        this.started = false;
        this.states = {};
        this.emit('newGame');
        break;
      case Msg.COURSE:
        this.courseId = String(message.courseId);
        this.courseName = String(message.courseName ?? '');
        this.settings = cleanSettings(message.settings);
        this.emit('course');
        break;
      case Msg.EVENT: {
        const event = cleanEvent(message.event);
        if (event) this.emit('event', String(message.from), event);
        break;
      }
      default:
    }
  }

  close(reason) {
    if (this.left) return;
    this.left = true;
    this.conn.close();
    this.emit('closed', reason);
  }

  sendState(state) {
    this.conn.send({ type: Msg.STATE, state });
  }

  chooseProfile(profile) {
    this.conn.send({ type: Msg.PROFILE, profile: profileToData(profile) });
  }

  chooseName(name) {
    this.conn.send({ type: Msg.PROFILE, name });
  }

  sendEvent(to, event) {
    const clean = cleanEvent(event);
    if (clean) this.conn.send({ type: Msg.EVENT, to, event: clean });
  }

  leave() {
    this.left = true;
    this.conn.close();
  }
}
