// Accounts, friends and the topplista on Dagens bana. Kept in a Supabase project (onlineConfig.js and
// supabase/schema.sql), spoken to with plain fetch: its sign-in (auth/v1) and its tables and functions (rest/v1).
// Without a project, or before signing in, the topplista shows this device's own best time only, kept here.
import { IS_TEST } from './site.js';
import { ONLINE } from './onlineConfig.js';
import { DEFAULT_SETTINGS } from './online/protocol.js';

const SESSION_KEY = 'skido.session';
const LOCAL_KEY = 'skido.best.';
const LAST_NAME_KEY = 'skido.lastName';
/** Names may be 3–20 letters, digits, spaces, - and _ (as in schema.sql). */
export const USERNAME_SHAPE = /^[A-Za-z0-9ÅÄÖåäöÆØæøÜüÉé_ -]{3,20}$/;
export const MIN_PASSWORD = 6;

/** True when the game has a server for accounts and the topplista. */
export function isOnline() {
  return Boolean(ONLINE.url && ONLINE.anonKey);
}

/** A course whose times go on the topplista: Dagens bana. */
export function isTopplistaCourse(courseId) {
  return /^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$/.test(courseId ?? '');
}

/**
 * Dagens bana is skied on exactly the same terms wherever it is played (alone, with Xbox controllers or in a
 * room): fri åkning, the standard speed and tempo, no gadgets, boost or pushing, the map as it is, no skier with
 * speeds of their own, no motionärer, and kraft and tempo that cannot be changed.
 */
export const DAILY_SETTINGS = Object.freeze({ ...DEFAULT_SETTINGS, gadgets: false, mirror: false, daily: true });

/** The settings a race on a course is skied with: for Dagens bana always DAILY_SETTINGS, whatever was chosen. */
export function fairSettings(courseId, settings = DEFAULT_SETTINGS) {
  return isTopplistaCourse(courseId) ? { ...DAILY_SETTINGS } : { ...settings, daily: false };
}

// ---------------------------------------------------------------- the account

let session = readSession();
const listeners = new Set();

/** The player signed in on this device, { id, username }, or null. */
export function currentPlayer() {
  return session ? { id: session.userId, username: session.username } : null;
}

/** Calls back whenever one signs in or out; returns a function that stops it. */
export function onAccountChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/** Makes an account. People sign in with a name and a password; no e-mail is asked for or sent. */
export async function signUp(username, password) {
  const name = cleanName(username);
  const problem = nameProblem(name);
  if (problem) throw new Error(problem);
  if (password.length < MIN_PASSWORD) throw new Error(`Lösenordet ska vara minst ${MIN_PASSWORD} tecken.`);
  if (!(await isNameFree(name))) throw new Error(`Namnet ${name} är redan taget. Välj ett annat.`);
  let data;
  try {
    data = await auth('signup', { email: emailFor(name), password, data: { username: name } });
  } catch (e) {
    // Taken at the same moment by someone else, or already an account (the same name in other capitals).
    if (e.status === 422 || e.status === 500) throw new Error(`Namnet ${name} är redan taget. Välj ett annat.`);
    throw e;
  }
  if (!data.access_token) throw new Error('Kontot skapades men kunde inte logga in. Prova att logga in.');
  keepSession(data, name);
}

/** The name as it will be kept: without spaces at the ends or two in a row. */
export function cleanName(username) {
  return username.trim().replace(/\s+/g, ' ');
}

/** What is wrong with a name for a new account, in words, or null. */
export function nameProblem(name) {
  if (name.length < 3) return 'Namnet behöver minst 3 tecken.';
  if (name.length > 20) return 'Namnet får vara högst 20 tecken.';
  if (!USERNAME_SHAPE.test(name)) return 'Bara bokstäver, siffror, mellanslag, - och _ går att använda.';
  return null;
}

/** True when no one has the name yet (capitals do not count). */
export function isNameFree(name) {
  return rpc('username_free', { p_username: cleanName(name) }, false);
}

/** The name last signed in with on this device, to fill in next time. */
export function lastName() {
  try {
    return localStorage.getItem(LAST_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

/** How many have asked to be friends and wait for an answer. */
export async function friendAsks() {
  if (!isOnline() || !session) return 0;
  return (await friends()).filter((m) => m.state === 'incoming').length;
}

export async function signIn(username, password) {
  const name = cleanName(username);
  if (!name || !password) throw new Error('Skriv ditt namn och lösenord.');
  let data;
  try {
    data = await auth('token?grant_type=password', { email: emailFor(name), password });
  } catch (e) {
    if (e.status === 400) throw new Error('Fel namn eller lösenord. Kolla stavningen – stora och små bokstäver spelar ingen roll i namnet, men i lösenordet.');
    throw e;
  }
  const profile = await rest(`profiles?id=eq.${data.user.id}&select=username`, { token: data.access_token });
  keepSession(data, profile[0]?.username ?? name);
}

export function signOut() {
  if (session && isOnline()) {
    fetch(`${ONLINE.url}/auth/v1/logout`, { method: 'POST', headers: headers(session.accessToken) }).catch(() => {});
  }
  session = null;
  saveSession();
}

/**
 * The address the server knows an account by: made from the name, so that people only need a name. Nothing
 * is ever sent to it; letters such as å are kept as hex.
 */
function emailFor(username) {
  const hex = [...new TextEncoder().encode(username.trim().toLowerCase())]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  return `u${hex}@${ONLINE.emailDomain}`;
}

function keepSession(data, username) {
  session = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() / 1000 + (data.expires_in ?? 3600),
    userId: data.user.id,
    username,
  };
  try {
    localStorage.setItem(LAST_NAME_KEY, username);
  } catch {
    // Not kept: the name is typed next time.
  }
  saveSession();
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY)) ?? null;
  } catch {
    return null;
  }
}

function saveSession() {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Private browsing: signed in until the page is closed.
  }
  listeners.forEach((f) => f(currentPlayer()));
}

let renewing = null;

/**
 * A fresh sign-in token, renewed when it is about to run out; null when not signed in. Calls at the same time
 * share one renewal: a renewal token may only be used once.
 */
async function token() {
  if (!session) return null;
  if (session.expiresAt - Date.now() / 1000 > 60) return session.accessToken;
  renewing ??= (async () => {
    try {
      const data = await auth('token?grant_type=refresh_token', { refresh_token: session.refreshToken });
      keepSession(data, session.username);
    } catch (e) {
      // Signed out elsewhere or for too long: sign in again. Without internet: try again next time.
      if (e.status === 400 || e.status === 401) {
        signOut();
        throw new Error('Du har blivit utloggad. Logga in igen.');
      }
      throw e;
    } finally {
      renewing = null;
    }
  })();
  await renewing;
  return session?.accessToken ?? null;
}

// ---------------------------------------------------------------- friends

/** My friends and friend asks: [{ id, username, state: 'friend' | 'incoming' | 'outgoing' }]. */
export async function friends() {
  if (!isOnline() || !session) return [];
  return rpc('my_friends', {});
}

/** Asks someone to be friends, by name. Returns what happened, in words. */
export async function askFriend(username) {
  const name = username.trim();
  const result = await rpc('request_friend', { p_username: name });
  return {
    asked: `Du har frågat ${name}. Ni blir vänner när hen säger ja.`,
    friends: `Du och ${name} är nu vänner!`,
    'no-such-player': `Det finns ingen spelare som heter ${name}.`,
    self: 'Det är ju du!',
    'not-logged-in': 'Logga in först.',
  }[result] ?? result;
}

export function acceptFriend(id) {
  return rpc('accept_friend', { p_other: id });
}

export function removeFriend(id) {
  return rpc('remove_friend', { p_other: id });
}

// ---------------------------------------------------------------- invites to rooms

/**
 * Invites a friend to a room (Spela på distans).
 * @returns a sentence for the player when it did not work, or null when it was sent
 */
export async function sendInvite(friendId, roomCode) {
  const result = await rpc('send_invite', { p_other: friendId, p_code: roomCode });
  if (result === 'sent') return null;
  return {
    'not-friends': 'Ni är inte vänner längre.',
    'bad-code': 'Rummet har en konstig kod.',
    'too-many': 'Du har skickat många inbjudningar nyss. Vänta en stund.',
    'not-logged-in': 'Logga in först.',
  }[result] ?? result;
}

/** Invites to me that wait for an answer: [{ id, username, room_code, created_at }], newest first. */
export async function invites() {
  if (!isOnline() || !session) return [];
  return rpc('my_invites', {});
}

/** Answers an invite: the room code when accepted (null if it is too old), nothing when declined. */
export function answerInvite(id, accept) {
  return rpc('answer_invite', { p_id: id, p_accept: accept });
}

/** How my invites to a room were answered: Map of friend id → 'waiting' | 'accepted' | 'declined'. */
export async function inviteAnswers(roomCode) {
  if (!isOnline() || !session) return new Map();
  const rows = await rpc('invite_answers', { p_code: roomCode });
  return new Map(rows.map((r) => [r.receiver, r.status]));
}

// ---------------------------------------------------------------- the topplista

/**
 * Saves a finished race: on the server when signed in, and the best on this device always.
 * @param run { seconds, splits, route } (route: see Race.recordRoute)
 * @param controls for Dagens bana the controls of the course skied, which must be those of the course kept on the
 *   server; none for a real course (Tävla)
 * @returns a sentence for the result box
 */
export async function saveRun(courseId, run, controls = null) {
  const local = localBest(courseId);
  const better = !local || run.seconds < local.seconds;
  if (better) keepLocal(courseId, run);
  if (!isOnline()) return better ? 'Ditt bästa på den här banan!' : `Ditt bästa är ${clock(local.seconds)}.`;
  if (IS_TEST) return 'Testversionen: tiden sparas inte på topplistan.';
  if (!session) return 'Logga in för att komma med på topplistan.';
  let place;
  try {
    place = await rpc('submit_run', { p_course: courseId, p_seconds: run.seconds, p_splits: run.splits,
      p_route: run.route, p_controls: controls ? controls.map((c) => [c.x, c.y]) : null });
  } catch (e) {
    // The server takes only times on the course kept there (the one everyone skis).
    if (/other course/.test(e.message)) return 'Du åkte en annan version av dagens bana. Ladda om sidan och åk igen – den här tiden räknas inte.';
    throw e;
  }
  return better ? `Ditt bästa! Plats ${place} på topplistan.` : `Ditt bästa är kvar: plats ${place} på topplistan.`;
}

/**
 * Saves a race on Dagens bana, wherever it was skied (alone, with Xbox controllers or in a room): only on the
 * course everyone skis, kept on the server (course.shared, see loadGenerated).
 * @returns a promise of a sentence for the result box
 */
export function saveDailyRun(course, run) {
  if (!course.shared) {
    return Promise.resolve('Dagens bana kunde inte hämtas från servern, så tiden kom inte med på topplistan.');
  }
  return saveRun(course.id, run, course.layout.controls);
}

/**
 * Everyone's best on a course, fastest first: [{ userId, username, seconds, splits, mine, friend }]. Offline,
 * only this device's own best.
 */
export async function topplista(courseId) {
  if (!isOnline()) {
    const local = localBest(courseId);
    return local ? [{ userId: 'me', username: 'Du', seconds: local.seconds, splits: local.splits, mine: true,
      friend: false }] : [];
  }
  const [rows, mates] = await Promise.all([
    rest(`best_runs?course_id=eq.${encodeURIComponent(courseId)}&select=user_id,seconds,splits,profiles(username)`
      + '&order=seconds.asc&limit=500'),
    friends().catch(() => []),
  ]);
  const friendIds = new Set(mates.filter((m) => m.state === 'friend').map((m) => m.id));
  return rows.map((r) => ({ userId: r.user_id, username: r.profiles?.username ?? '?', seconds: r.seconds,
    splits: r.splits, mine: r.user_id === session?.userId, friend: friendIds.has(r.user_id) }));
}

/**
 * Dagens bana as kept on the server: { map_id, controls: [[x, y], …], exchanges }, or null if no one has
 * opened it yet. The first to open it lays it and keeps it there (pinDaily), and everyone else skis exactly that
 * course, whatever version of the game they have.
 */
export async function dailyPin(courseId) {
  const rows = await rest(`daily_courses?course_id=eq.${encodeURIComponent(courseId)}&select=map_id,controls,exchanges`);
  return rows[0] ?? null;
}

/** Keeps a newly laid Dagens bana on the server, unless someone was first: returns the one kept (see dailyPin). */
export async function pinDaily(courseId, mapId, controls, exchanges) {
  // The test version never lays Dagens bana for everyone (see site.js): it skis its own, off the topplista.
  if (IS_TEST) return null;
  const rows = await rpc('pin_daily', { p_course: courseId, p_map: mapId, p_controls: controls,
    p_exchanges: exchanges }, Boolean(session));
  return rows[0] ?? null;
}

/**
 * How many Dagens banor each player has won (the fastest time when the day was over): Map of user id →
 * { username, wins }, most wins first. Empty without a server.
 */
export async function dailyWins() {
  if (!isOnline()) return new Map();
  const rows = await rpc('daily_wins', {}, false);
  return new Map(rows.map((r) => [r.user_id, { username: r.username, wins: r.wins }]));
}

/**
 * Everyone's trophies: Map of user id → { username, wins, leads }. wins: 🏆, the Dagens banor won (the fastest
 * when the day was over). leads: 🥇, the real courses where they have the fastest time (Tävla), as
 * [{ courseId, seconds }]. Most 🏆 first, then most 🥇. Empty without a server; a part the server cannot give
 * yet (its SQL not run) is left out.
 */
export async function trophies() {
  if (!isOnline()) return new Map();
  const [wins, leaders] = await Promise.all([rpc('daily_wins', {}, false).catch(() => []),
    rpc('course_leaders', {}, false).catch(() => [])]);
  const all = new Map();
  const of = (id, username) => {
    if (!all.has(id)) all.set(id, { username, wins: 0, leads: [] });
    return all.get(id);
  };
  for (const r of wins) of(r.user_id, r.username).wins = r.wins;
  for (const r of leaders) of(r.user_id, r.username).leads.push({ courseId: r.course_id, seconds: r.seconds });
  return new Map([...all].sort(([, a], [, b]) => b.wins - a.wins || b.leads.length - a.leads.length
    || a.username.localeCompare(b.username, 'sv')));
}

/** 🏆 and 🥇 after a name, as HTML (see trophies); empty with none. */
export function trophiesHtml(t) {
  if (!t) return '';
  const parts = [];
  if (t.wins) parts.push(`<span title="Vunna dagens banor">🏆${t.wins}</span>`);
  if (t.leads.length) parts.push(`<span title="Banor där hen har snabbaste tiden">🥇${t.leads.length}</span>`);
  return parts.length ? ` <span class="trophies">${parts.join(' ')}</span>` : '';
}

/** The way someone skied their best on a course (see Race.recordRoute), as [{ x, y }], or null. */
export async function routeOf(courseId, userId) {
  if (userId === 'me' || !isOnline()) return unpackRoute(localBest(courseId)?.route);
  const rows = await rest(`best_runs?course_id=eq.${encodeURIComponent(courseId)}&user_id=eq.${userId}&select=route`);
  return unpackRoute(rows[0]?.route);
}

/** [x0, y0, dx1, dy1, …] to [{ x, y }]. */
export function unpackRoute(packed) {
  if (!packed?.length) return null;
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    x += packed[i];
    y += packed[i + 1];
    points.push({ x, y });
  }
  return points;
}

function clock(seconds) {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function localBest(courseId) {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY + courseId)) ?? null;
  } catch {
    return null;
  }
}

function keepLocal(courseId, run) {
  try {
    localStorage.setItem(LOCAL_KEY + courseId, JSON.stringify(run));
  } catch {
    // Full or private: the time is still sent to the server.
  }
}

// ---------------------------------------------------------------- talking to the server

/**
 * The key goes in apikey, a signed-in player's token in Authorization. The older kind of key (a long JWT, "anon")
 * goes in Authorization too when no one is signed in; the newer kind (sb_publishable_…) must not.
 */
function headers(accessToken) {
  const bearer = accessToken ?? (ONLINE.anonKey.startsWith('sb_') ? null : ONLINE.anonKey);
  return { apikey: ONLINE.anonKey, 'Content-Type': 'application/json',
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) };
}

function auth(path, body) {
  return send(`${ONLINE.url}/auth/v1/${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
}

async function rest(path, { token: given } = {}) {
  return send(`${ONLINE.url}/rest/v1/${path}`, { headers: headers(given ?? await token()) });
}

async function rpc(name, args, signedIn = true) {
  return send(`${ONLINE.url}/rest/v1/rpc/${name}`, { method: 'POST',
    headers: headers(signedIn ? await token() : null), body: JSON.stringify(args) });
}

async function send(url, init) {
  if (!isOnline()) throw new Error('Spelet har ingen server för konton än.');
  let response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error('Kommer inte åt servern. Är du ansluten till internet?');
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!response.ok) {
    const message = response.status === 429 ? 'För många försök på kort tid. Vänta en stund och försök igen.'
      : response.status >= 500 && response.status !== 500 ? 'Servern svarar inte just nu. Försök igen om en stund.'
        : data?.msg ?? data?.message ?? data?.error_description ?? `Fel ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}
