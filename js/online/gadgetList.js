// The list of all gadgets and what they do, shown in the waiting room and from the ☰ menu in the race.
import { GADGETS } from './gadgets.js';
import { escapeHtml } from '../format.js';
import { PUSH_RULES } from './push.js';
import { spareSymbolSvg } from './spares.js';

export function gadgetListHtml() {
  return `
    <div class="muted gadget-list-intro">Med prylar får man en pryl vid de guldblinkande kontrollerna om
      prylfältet är tomt. Tryck på prylfältet för att använda den. BOOST-knappen laddas upp av sig själv, och KNUFFA går när någon
      åker bredvid dig.</div>
    <ul class="gadget-list">${GADGETS.map((g) => `
      <li><span class="gadget-symbol">${g.symbol}</span>
        <div><b>${escapeHtml(g.name)}</b><div>${escapeHtml(g.description)}</div></div></li>`).join('')}
      <li><span class="gadget-symbol boost-symbol">BOOST</span>
        <div><b>Boost</b><div>Laddas upp på 30 sekunder. Ger 50 % mer fart i 5 sekunder.</div></div></li>
      <li><span class="gadget-symbol">🤜</span>
        <div><b>Knuffa</b><div>Går bara när någon åker nära dig (inom ${PUSH_RULES.meters} m). Tryck många gånger:
          varje tryck har en liten chans att knuffa omkull den närmaste. Den som ramlar ligger still i
          ${PUSH_RULES.fallSeconds[0]}–${PUSH_RULES.fallSeconds[1]} sekunder och kan bryta staven (1 på 4, 7 % långsammare)
          eller skidan (1 på 10, 20 % långsammare); med båda av går det hälften så fort.</div></div></li>
      <li><span class="gadget-symbol">✋</span>
        <div><b>Sno</b><div>Har du en trasig stav eller skida blir KNUFFA till SNO. Tryck många gånger när någon åker
          nära dig (inom ${PUSH_RULES.meters} m): varje tryck har ${Math.round(PUSH_RULES.stealChance * 100)} % chans att sno
          en hel stav eller skida från en annan spelare och ${Math.round(PUSH_RULES.botStealChance * 100)} % från en
          motionär. Du får tillbaka farten, och den du snodde från får din trasiga och blir långsam i stället
          (en motionär märker inget). Man kan bara sno det som den andra har helt.</div></div></li>
      <li><span class="gadget-symbol">${spareSymbolSvg()}</span>
        <div><b>Reservutrustning</b><div>Tre lila prickar med en gaffel bredvid på kartan (IOF:s symbol). Pricken
          visar var på spåret den finns. Åker du förbi med trasig stav eller skida får du nya, och farten blir som
          vanligt igen.</div></div></li>
    </ul>`;
}
