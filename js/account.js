// 👤 Konto: sign in, make an account, and friends. In a box over the screen, as Så spelar du (help.js).
import { escapeHtml } from './format.js';
import { isOnline, currentPlayer, signIn, signUp, signOut, friends, askFriend, acceptFriend, removeFriend,
  MIN_PASSWORD } from './topplista.js';

/** Opens the account box. onClose is called when it is closed. */
export function showAccount(onClose = null) {
  document.querySelector('.help-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'help-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = `
    <div class="help-card account-card">
      <header class="help-head"><h2>👤 Konto</h2><button class="btn" data-close aria-label="Stäng">✕</button></header>
      <div class="help-body account-body"></div>
    </div>`;
  document.body.append(overlay);
  const body = overlay.querySelector('.account-body');
  const close = () => {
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
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const render = () => {
    if (!isOnline()) {
      body.innerHTML = `<p>Konton och topplistan med alla spelare är inte påslagna i spelet än.</p>
        <p>Tills dess sparas ditt bästa på varje Dagens bana på den här enheten, och du kan köra om det.</p>`;
    } else if (currentPlayer()) renderSignedIn();
    else renderSignIn('in');
  };

  const renderSignIn = (tab) => {
    body.innerHTML = `
      <nav class="help-tabs account-tabs">
        <button class="btn ${tab === 'in' ? 'chosen' : ''}" data-tab="in">Logga in</button>
        <button class="btn ${tab === 'up' ? 'chosen' : ''}" data-tab="up">Skapa konto</button>
      </nav>
      <p class="muted">${tab === 'up'
        ? 'Välj ett namn som syns på topplistan och för dina vänner, och ett lösenord. Ingen e-post behövs – men glöm inte lösenordet, det går inte att få ett nytt.'
        : 'Logga in med ditt namn och lösenord.'}</p>
      <form class="account-form">
        <label>Namn<input name="username" autocomplete="username" maxlength="20" required></label>
        <label>Lösenord<input name="password" type="password" minlength="${MIN_PASSWORD}"
          autocomplete="${tab === 'up' ? 'new-password' : 'current-password'}" required></label>
        <button class="btn primary" type="submit">${tab === 'up' ? 'Skapa konto' : 'Logga in'}</button>
        <div class="account-message" role="status"></div>
      </form>`;
    body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => renderSignIn(b.dataset.tab)));
    const form = body.querySelector('form');
    form.username.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = form.querySelector('.account-message');
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      message.textContent = tab === 'up' ? 'Skapar kontot …' : 'Loggar in …';
      try {
        await (tab === 'up' ? signUp : signIn)(form.username.value, form.password.value);
        render();
      } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
      }
    });
  };

  const renderSignedIn = () => {
    const me = currentPlayer();
    body.innerHTML = `
      <p>Inloggad som <b>${escapeHtml(me.username)}</b>
        <button class="btn small-button" data-action="sign-out">Logga ut</button></p>
      <h4>Vänner</h4>
      <p class="muted">Dina vänner märks med ★ på topplistan.</p>
      <form class="account-form friend-form">
        <label>Lägg till en vän<input name="friend" placeholder="vännens namn" maxlength="20" required></label>
        <button class="btn primary" type="submit">Fråga</button>
        <div class="account-message" role="status"></div>
      </form>
      <ul class="friend-list"><li class="muted">Hämtar vänner …</li></ul>`;
    body.querySelector('[data-action=sign-out]').addEventListener('click', () => {
      signOut();
      render();
    });
    const form = body.querySelector('.friend-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = form.querySelector('.account-message');
      try {
        message.textContent = await askFriend(form.friend.value);
        form.friend.value = '';
        loadFriends();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    loadFriends();
  };

  const loadFriends = async () => {
    const list = body.querySelector('.friend-list');
    if (!list) return;
    let mates;
    try {
      mates = await friends();
    } catch (error) {
      list.innerHTML = `<li class="muted">${escapeHtml(error.message)}</li>`;
      return;
    }
    if (!mates.length) {
      list.innerHTML = '<li class="muted">Inga vänner än. Fråga någon med deras namn i spelet.</li>';
      return;
    }
    const order = { incoming: 0, friend: 1, outgoing: 2 };
    mates.sort((a, b) => order[a.state] - order[b.state]);
    list.innerHTML = mates.map((m) => `
      <li data-id="${escapeHtml(m.id)}">
        <span>${m.state === 'friend' ? '★' : m.state === 'incoming' ? '✉️' : '⏳'} ${escapeHtml(m.username)}</span>
        <span class="muted">${m.state === 'incoming' ? 'vill bli din vän' : m.state === 'outgoing' ? 'har inte svarat än' : ''}</span>
        ${m.state === 'incoming' ? '<button class="btn primary small-button" data-do="accept">Ja</button>' : ''}
        <button class="btn small-button" data-do="remove">${m.state === 'friend' ? 'Ta bort' : m.state === 'incoming' ? 'Nej' : 'Ångra'}</button>
      </li>`).join('');
    list.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.closest('li').dataset.id;
      b.disabled = true;
      try {
        await (b.dataset.do === 'accept' ? acceptFriend : removeFriend)(id);
      } finally {
        loadFriends();
      }
    }));
  };

  render();
}
