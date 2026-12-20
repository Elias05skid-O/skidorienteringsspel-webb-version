// The list of all gadgets and what they do, shown in the waiting room and from the ☰ menu in the race.
import { GADGETS } from './gadgets.js';
import { escapeHtml } from '../format.js';

export function gadgetListHtml() {
  return `
    <div class="muted gadget-list-intro">Med prylar får man en pryl vid de guldblinkande kontrollerna om
      prylfältet är tomt. Tryck på prylfältet för att använda den. BOOST-knappen laddas upp av sig själv.</div>
    <ul class="gadget-list">${GADGETS.map((g) => `
      <li><span class="gadget-symbol">${g.symbol}</span>
        <div><b>${escapeHtml(g.name)}</b><div>${escapeHtml(g.description)}</div></div></li>`).join('')}
      <li><span class="gadget-symbol boost-symbol">BOOST</span>
        <div><b>Boost</b><div>Laddas upp på 30 sekunder. Ger 50 % mer fart i 5 sekunder.</div></div></li>
    </ul>`;
}
