// 👤 Konto: sign in, make an account, and friends. In a box over the screen, as Så spelar du (help.js).
import { escapeHtml } from './format.js';
import { isOnline, currentPlayer, signIn, signUp, signOut, friends, askFriend, acceptFriend, removeFriend,
  MIN_PASSWORD, cleanName, nameProblem, isNameFree, lastName, trophies, trophiesHtml } from './topplista.js';
import { loadCatalog } from './course.js';

/** How long after the last key the name is checked, in ms. */
const NAME_CHECK_DELAY = 350;

/**
 * Opens the account box.
 * @param onClose called when it is closed
 * @param start 'in' or 'up' to open at signing in or making an account; by default signing in when this device
 *   has been signed in before, else making an account
 */
export function showAccount(onClose = null, start = null) {
  document.querySelector('.help-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'help-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Konto');
  overlay.innerHTML = `
    <div class="help-card account-card">
      <header class="help-head"><h2>👤 Konto</h2><button class="btn" data-close aria-label="Stäng">✕</button></header>
      <div class="help-body account-body"></div>
    </div>`;
  document.body.append(overlay);
  const body = overlay.querySelector('.account-body');
  let nameTimer = 0;
  const close = () => {
    clearTimeout(nameTimer);
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey, true);
  overlay.querySelector('[data-close]').addEventListener('click', close);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });

  const render = () => {
    if (!isOnline()) {
      body.innerHTML = `<p>Konton och topplistan med alla spelare är inte påslagna i spelet än.</p>
        <p>Tills dess sparas ditt bästa på varje Dagens bana på den här enheten.</p>`;
    } else if (currentPlayer()) renderSignedIn();
    else renderSignIn(start ?? (lastName() ? 'in' : 'up'));
  };

  // ---------------------------------------------------------------- signing in and making an account

  const renderSignIn = (tab) => {
    const up = tab === 'up';
    body.innerHTML = `
      <div class="segmented" role="tablist">
        <button class="btn ${up ? '' : 'chosen'}" data-tab="in" role="tab" aria-selected="${!up}">Logga in</button>
        <button class="btn ${up ? 'chosen' : ''}" data-tab="up" role="tab" aria-selected="${up}">Skapa konto</button>
      </div>
      <p class="account-lead">${up
        ? 'Med ett konto kommer dina tider på <b>topplistan</b>, och du kan tävla mot dina <b>vänner</b>. Det behövs bara ett namn och ett lösenord – ingen e-post.'
        : 'Välkommen tillbaka! Logga in med ditt namn och lösenord.'}</p>
      <form class="account-form" novalidate>
        <label class="field">
          <span>Namn${up ? ' <small>– syns på topplistan</small>' : ''}</span>
          <input name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false"
            maxlength="20" placeholder="${up ? 't.ex. Elias' : 'ditt namn'}" value="${escapeHtml(up ? '' : lastName())}">
          <small class="field-note" data-note="name">${up ? '3–20 tecken: bokstäver, siffror, mellanslag, - och _' : ''}</small>
        </label>
        <label class="field">
          <span>Lösenord</span>
          <span class="password-row">
            <input name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}"
              placeholder="${up ? `minst ${MIN_PASSWORD} tecken` : ''}">
            <button class="btn" type="button" data-action="show" aria-label="Visa lösenordet">👁</button>
          </span>
          <small class="field-note" data-note="password">${up ? 'Skriv upp det någonstans: det går inte att få ett nytt om du glömmer det.' : ''}</small>
        </label>
        <div class="account-message" role="alert"></div>
        <button class="btn primary big-submit" type="submit">${up ? 'Skapa konto' : 'Logga in'}</button>
      </form>
      <p class="muted account-switch">${up
        ? 'Har du redan ett konto? <button class="link-button" type="button" data-tab="in">Logga in</button>'
        : 'Ny här? <button class="link-button" type="button" data-tab="up">Skapa ett konto</button> – det tar tio sekunder.'}</p>`;
    body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      start = b.dataset.tab;
      renderSignIn(b.dataset.tab);
    }));
    const form = body.querySelector('form');
    const message = form.querySelector('.account-message');
    const submit = form.querySelector('[type=submit]');
    const nameNote = form.querySelector('[data-note=name]');
    const showButton = form.querySelector('[data-action=show]');
    showButton.addEventListener('click', () => {
      const shown = form.password.type === 'text';
      form.password.type = shown ? 'password' : 'text';
      showButton.textContent = shown ? '👁' : '🙈';
      showButton.setAttribute('aria-label', shown ? 'Visa lösenordet' : 'Dölj lösenordet');
      form.password.focus();
    });
    (up || !form.username.value ? form.username : form.password).focus();

    // Making an account: the name is checked while it is typed, so one knows before pressing.
    let nameOk = false;
    const setNote = (text, kind) => {
      nameNote.textContent = text;
      nameNote.dataset.kind = kind;
    };
    if (up) {
      form.username.addEventListener('input', () => {
        clearTimeout(nameTimer);
        nameOk = false;
        const name = cleanName(form.username.value);
        if (!name) {
          setNote('3–20 tecken: bokstäver, siffror, mellanslag, - och _', '');
          return;
        }
        const problem = nameProblem(name);
        if (problem) {
          setNote(problem, name.length < 3 ? '' : 'bad');
          return;
        }
        setNote('Kollar om namnet är ledigt …', '');
        nameTimer = setTimeout(async () => {
          try {
            const free = await isNameFree(name);
            if (cleanName(form.username.value) !== name) return;
            nameOk = free;
            setNote(free ? `✓ ${name} är ledigt` : `✗ ${name} är redan taget`, free ? 'good' : 'bad');
          } catch {
            setNote('', '');
          }
        }, NAME_CHECK_DELAY);
      });
    }
    form.addEventListener('input', () => { message.textContent = ''; });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const name = form.username.value;
      const password = form.password.value;
      if (up) {
        const problem = nameProblem(cleanName(name)) ?? (password.length < MIN_PASSWORD
          ? `Lösenordet behöver minst ${MIN_PASSWORD} tecken.` : null);
        if (problem) {
          message.textContent = problem;
          (password.length < MIN_PASSWORD && !nameProblem(cleanName(name)) ? form.password : form.username).focus();
          return;
        }
      }
      submit.disabled = true;
      submit.classList.add('busy');
      submit.textContent = up ? 'Skapar kontot …' : 'Loggar in …';
      try {
        await (up ? signUp : signIn)(name, password);
        if (up) renderWelcome();
        else render();
      } catch (error) {
        message.textContent = error.message;
        submit.disabled = false;
        submit.classList.remove('busy');
        submit.textContent = up ? 'Skapa konto' : 'Logga in';
        (up && !nameOk ? form.username : form.password).focus();
      }
    });
  };

  const renderWelcome = () => {
    const me = currentPlayer();
    body.innerHTML = `
      <div class="welcome-box">
        <div class="avatar big">${escapeHtml(initial(me.username))}</div>
        <h3>Välkommen, ${escapeHtml(me.username)}!</h3>
        <p>Ditt konto är klart. Nu hamnar dina tider på Dagens bana på topplistan.</p>
        <ol class="next-steps">
          <li><b>Lägg till vänner</b> med deras namn, så märks de med ★ på topplistan.</li>
          <li><b>Kör dagens bana</b> – sprint, medel eller lång – och se var du hamnar.</li>
          <li><b>▶ Kolla om</b> under topplistan för att se hur de snabbaste åkte.</li>
        </ol>
        <div class="welcome-buttons">
          <button class="btn primary" data-action="friends">Lägg till vänner</button>
          <button class="btn" data-action="done">Börja spela</button>
        </div>
      </div>`;
    body.querySelector('[data-action=friends]').addEventListener('click', () => {
      renderSignedIn();
      body.querySelector('.friend-form input')?.focus();
    });
    body.querySelector('[data-action=done]').addEventListener('click', close);
  };

  // ---------------------------------------------------------------- signed in: friends

  const renderSignedIn = () => {
    const me = currentPlayer();
    body.innerHTML = `
      <div class="me-row">
        <div class="avatar">${escapeHtml(initial(me.username))}</div>
        <div class="me-name"><b>${escapeHtml(me.username)}</b><small class="muted">inloggad</small></div>
        <button class="btn small-button" data-action="sign-out">Logga ut</button>
      </div>
      <h4>Mina pokaler</h4>
      <div class="my-trophies"><p class="muted">Hämtar …</p></div>
      <h4>Vänner</h4>
      <form class="friend-form">
        <input name="friend" placeholder="Skriv en väns namn" maxlength="20" autocomplete="off" autocapitalize="off"
          spellcheck="false" aria-label="Vännens namn">
        <button class="btn primary" type="submit">Lägg till</button>
      </form>
      <div class="account-message" role="status"></div>
      <ul class="friend-list"><li class="muted">Hämtar vänner …</li></ul>`;
    body.querySelector('[data-action=sign-out]').addEventListener('click', () => {
      signOut();
      start = 'in';
      render();
    });
    const form = body.querySelector('.friend-form');
    const message = body.querySelector('.account-message');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = cleanName(form.friend.value);
      if (!name) {
        form.friend.focus();
        return;
      }
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try {
        message.textContent = await askFriend(name);
        form.friend.value = '';
        loadFriends();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        button.disabled = false;
        form.friend.focus();
      }
    });
    loadFriends();
    loadTrophies();
  };

  /** Everyone's trophies, fetched once while the box is open (see trophies in topplista.js). */
  let allTrophies = null;
  const getTrophies = () => (allTrophies ??= trophies().catch(() => new Map()));

  /** 🏆 for each Dagens bana won and 🥇 for each course where one has the fastest time, with those courses. */
  const loadTrophies = async () => {
    const box = body.querySelector('.my-trophies');
    const [all, catalog] = await Promise.all([getTrophies(), loadCatalog().catch(() => null)]);
    if (!box || !body.contains(box)) return;
    const mine = all.get(currentPlayer()?.id) ?? { wins: 0, leads: [] };
    const names = new Map();
    catalog?.categories.forEach((c) => c.years.forEach((y) => y.events.forEach((e) => e.classes.forEach(
      (cls) => cls.courses.forEach((course) => names.set(course.id, course.name))))));
    box.innerHTML = `
      <div class="trophy-row"><span class="trophy-big">🏆</span><div><b>${mine.wins} ${mine.wins === 1
        ? 'vunnen dagens bana' : 'vunna dagens banor'}</b><small class="muted">snabbast när dagen var slut</small></div></div>
      <div class="trophy-row"><span class="trophy-big">🥇</span><div><b>${mine.leads.length} banrekord</b><small class="muted">banor där du har snabbaste tiden i Tävla</small></div></div>
      ${mine.leads.length ? `<ul class="lead-list">${mine.leads.map((l) => `<li>🥇 ${escapeHtml(names.get(l.courseId)
        ?? l.courseId)} <span class="muted">${clock(l.seconds)}</span></li>`).join('')}</ul>` : ''}`;
  };

  const loadFriends = async () => {
    const list = body.querySelector('.friend-list');
    if (!list) return;
    let mates;
    let all;
    try {
      [mates, all] = await Promise.all([friends(), getTrophies()]);
    } catch (error) {
      list.innerHTML = `<li class="muted">${escapeHtml(error.message)}</li>`;
      return;
    }
    if (!body.contains(list)) return;
    if (!mates.length) {
      list.innerHTML = '<li class="muted empty">Inga vänner än. Skriv en kompis namn ovanför – hen behöver ha ett konto i spelet.</li>';
      return;
    }
    const order = { incoming: 0, friend: 1, outgoing: 2 };
    mates.sort((a, b) => order[a.state] - order[b.state] || a.username.localeCompare(b.username, 'sv'));
    const words = { incoming: 'vill bli din vän', friend: 'vän', outgoing: 'väntar på svar' };
    list.innerHTML = mates.map((m) => `
      <li class="mate ${m.state}" data-id="${escapeHtml(m.id)}" data-name="${escapeHtml(m.username)}">
        <div class="avatar small">${escapeHtml(initial(m.username))}</div>
        <div class="friend-name"><b>${escapeHtml(m.username)}${m.state === 'friend' ? ' ★' : ''}${trophiesHtml(all.get(m.id))}</b>
          <small class="muted">${words[m.state]}</small></div>
        ${m.state === 'incoming' ? '<button class="btn primary small-button" data-do="accept">Ja</button>' : ''}
        <button class="btn small-button" data-do="remove">${m.state === 'friend' ? 'Ta bort' : m.state === 'incoming' ? 'Nej' : 'Ångra'}</button>
      </li>`).join('');
    list.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', async () => {
      const li = b.closest('li');
      if (b.dataset.do === 'remove' && li.classList.contains("friend")
        && !confirm(`Ta bort ${li.dataset.name} som vän?`)) return;
      li.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      try {
        await (b.dataset.do === 'accept' ? acceptFriend : removeFriend)(li.dataset.id);
      } catch (error) {
        body.querySelector('.account-message').textContent = error.message;
      }
      loadFriends();
    }));
  };

  render();
}

function clock(seconds) {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function initial(name) {
  return [...name.trim()][0]?.toUpperCase() ?? '?';
}
