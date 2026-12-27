// Så spelar du: help for new players, in a box over the screen. Opened from the start screen and the course list
// (and anywhere else that calls showHelp). One tab per subject; the text follows what the game really does.
import { BOT_RULES } from './trailBots.js';

const SEEN_KEY = 'skido.helpSeen';

const TOPICS = [
  {
    key: 'goal', title: 'Målet',
    html: `
      <p>Du åker skidorientering på riktiga tävlingskartor. Ta kontrollerna <b>i nummerordning</b>, från
      starten till målet, så fort du kan. En kontroll är tagen när du åker in i ringen.</p>
      <p>Det snabbaste är sällan rakt fram. På skidor går det mycket fortare på spår än i lös snö, så
      välj väg längs spåren, som i en riktig tävling.</p>
      <p>Tiden för varje sträcka syns i listan till höger, och när du kommer i mål får du hela resultatet.</p>`,
  },
  {
    key: 'map', title: 'Kartan',
    html: `
      <ul class="help-symbols">
        <li><span class="sym triangle"></span><b>Start</b> – triangeln, spetsen pekar mot första kontrollen.</li>
        <li><span class="sym ring"></span><b>Kontroll</b> – ringarna med nummer. Den röda ringen är nästa.</li>
        <li><span class="sym exchange"></span><b>Kartbyte</b> – ring med triangel i: här byts kartan och nästa del av banan visas.</li>
        <li><span class="sym finish"></span><b>Mål</b> – dubbelringen.</li>
      </ul>
      <p><b>Spåren</b> är gröna. Heldragna breda spår går fortast, smala och streckade lite långsammare,
      och utanför spåren går det långsamt. Backar känns: uppför går segare och nedför fortare.</p>
      <p><b>Grönt rutnät</b> är ett stort preparerat område, som ett jättebrett bredspår (till exempel vid stadion
      och målet i Falun). När du genar åker du där lika fort som på bredspåren, åt vilket håll du vill.</p>
      <p><b>Sjöar och vatten</b> med svart kant runt sig går inte att gena över – du stannar vid kanten och glider
      längs den. Vatten utan svart kant kan du åka rakt över. Går ett spår över vattnet följer du det som vanligt.</p>
      <p>Lila punkter med en gaffel är reservutrustning, som finns i spellägen med prylar.</p>`,
  },
  {
    key: 'steer', title: 'Styra',
    html: `
      <h4>Dator</h4>
      <p>Styr med <b>piltangenterna</b> eller <b>W A S D</b>, eller klicka på kartan dit du vill åka.
      <b>Q / E</b> ändrar hur hårt du tar i, <b>+ / −</b> tempot (hur fort tiden går), <b>R</b> börjar om och
      du zoomar med scrollhjulet.</p>
      <h4>Telefon och surfplatta</h4>
      <p>Styr med <b>spaken nere till vänster</b>: ju längre ut, desto fortare. Nyp med två fingrar för att zooma.</p>
      <h4>Xbox-kontroll</h4>
      <p>Vänster spak styr, höger spak vrider kartan, <b>RT</b> är gas och <b>LT</b> broms. <b>A</b> ger boost,
      <b>X</b> använder en pryl och <b>Y</b> knuffar eller snor. <b>LB</b> zoomar ut och <b>RB</b> in. ☰ öppnar menyn.</p>
      <h4>Spårhjälp</h4>
      <p>Styr du ungefär längs ett spår följer åkaren spåret av sig själv, runt kurvor också. På
      <b>bredspåren</b> är hjälpen extra stark. Styr tydligt åt ett annat håll för att lämna spåret.</p>`,
  },
  {
    key: 'modes', title: 'Spellägen',
    html: `
      <p><b>🎿 Spela själv</b> – välj en tävling, klass och bana. <i>Fri åkning</i>: du genar där du vill.
      <i>Följ spåren</i>: du väljer bara väg i korsningarna (← →, ↑ rakt fram, ↓ vänd) och spelet åker åt dig.
      Går två vägar åt samma håll tar två tryck åt det hållet den inre av dem.
      Det läget är i <b>beta</b>: spåren läses in från kartan, så i vissa korsningar går det inte att svänga än.
      Välj <b>🏋️ Träna</b> för att ställa in fart och tempo själv, eller <b>🏆 Tävla</b> för att tävla om den
      snabbaste tiden på banan: fri åkning med samma fart för alla, som Dagens bana, och ditt bästa kommer med på
      banans topplista (logga in först).</p>
      <p><b>📅 Dagens bana</b> – en ny bana varje dag som spelet lägger på en av kartorna, samma för alla:
      en sprint, en medeldistans eller en långdistans, lika stor chans för varje. Den är exakt likadan överallt,
      själv, med Xbox-kontroller och i rum: normal fart, inga prylar, ingen boost, ingen spegelvänd karta,
      standardåkaren och inga motionärer. Den körs i Fri åkning med samma fart för alla (som i flerspelarläget), och
      tiden hamnar på <b>🏆 topplistan</b> om den är ditt bästa och du är inloggad, var du än åker: själv, i ett rum
      eller med Xbox-kontroller (där är Spelare 1 den som är inloggad). Med SkiErg går den inte. Där syns alla som kört banan, snabbast först, och dina vänner
      märks med ★. Med <b>▶ Kolla om</b> ser du allas snabbaste åkningar samtidigt på kartan – tryck på en åkare för att
      följa hen. Den som är
      snabbast när dagen är slut vinner en 🏆, och topplistan visar hur många dagens banor var och en har vunnit.</p>
      <p><b>Pokaler</b> – 🏆 för varje Dagens bana du vinner, och 🥇 banrekord för varje bana där du har snabbaste
      tiden i Tävla. Du ser dina under 👤 Konto.</p>
      <p><b>🎵 Musik</b> – spelet har en egen skön låt. Stäng av eller sätt på den med 🎵 på startskärmen och i
      banvalet, eller M på tangentbordet.</p>
      <p><b>👤 Konto</b> – uppe till höger på startskärmen. Välj ett namn och ett lösenord (ingen e-post).
      Lägg till vänner med deras namn; ni blir vänner när de säger ja.</p>
      <p><b>🎲 Slumpa bana</b> – en riktig tävlingsbana på måfå, eller en helt ny bana.</p>
      <p><b>🎮 Xbox-kontroller</b> – 1–8 spelare på samma skärm, som delas. Välj fart, spegelvänd karta och
      om ni vill ha prylar.</p>
      <p><b>📱 Spela på distans</b> – var och en på sin telefon eller dator. En skapar ett rum och de andra
      går med med rumskoden.</p>
      <p><b>🚣 SkiErg</b> – anslut en SkiErg med Bluetooth, så åker du på kartan när du drar. Farten på SkiErgen är
      stakning på smalspår på plan mark; på bredspår går det fortare (ungefär 20–30 %), och uppför långsammare
      och nedför fortare, efter banans fart från GPX-spår. Vägen i nästa
      korsning väljer du med tangenterna, skärmen eller en <b>Xbox-kontroll</b>: höger spak åt höger = höger,
      åt vänster = vänster, nedåt = vänd (uppåt = rakt fram), eller knapparna <b>Y</b> höger, <b>A</b> vänster,
      <b>B</b> vänd (<b>X</b> rakt fram). <b>LB</b> zoomar ut och <b>RB</b> in. Tryck på en knapp på kontrollen en gång så hittar spelet den.
      Där två vägar går åt samma håll (som i ett K) tar ett dubbeltryck åt vänster eller höger den inre av
      dem; rakt fram tar alltid den rakaste vägen. Kameran visar sträckan du åker så stort som möjligt, alltid med kontrollen
      och en väg dit längs spåren i bild (zoomar ut om vägen går långt runt). När inga korsningar är kvar
      före kontrollen kommer nästa sträcka in också. ⛶ (eller F) ger helskärm. Ligger en kontroll eller
      målet utanför spåren räcker det att åka förbi närmaste ställe på spåren.</p>
      <p><b>SkiErg med iPhone eller iPad:</b> Safari och de andra webbläsarna där kan inte ansluta till Bluetooth.
      Ladda ner gratisappen <b>Bluefy – Web BLE Browser</b> från App Store och öppna spelet i den. På dator och
      Android fungerar Chrome och Edge.</p>`,
  },
  {
    key: 'gadgets', title: 'Prylar och motionärer',
    html: `
      <p><b>Motionärer</b> åker runt på bredspåren när man spelar mot andra. Kör du in i en krockar du och står still,
      längre ju fortare du åkte: ${BOT_RULES.crashSeconds.least} sekund om du nästan stod still och upp till
      ${BOT_RULES.crashSeconds.most} sekunder i full fart. Åk runt dem, eller sakta in.</p>
      <p><b>Prylar</b> (i lägen med prylar): kontroller som blinkar guld ger en pryl. Snöboll, fluorvalla,
      bromsslada och mycket mer. Listan <i>Prylar – vad de gör</i> finns i menyn.</p>
      <p><b>Knuffa</b>: åker du bredvid någon kan du trycka på KNUFFA om och om igen tills hen ramlar. Då kan
      staven eller skidan gå av, och det går långsammare. Med något trasigt blir knappen <b>SNO</b>: tryck många
      gånger nära en annan spelare eller en motionär för att sno en hel stav eller skida. Du kan också åka förbi en
      plats med reservutrustning och få nya.</p>
      <p><b>💨 Smit förbi</b>: åker en motionär rakt mot dig får hen en gul ring. Precis innan krocken blir ringen
      grön och det står SMIT FÖRBI – tryck då på knappen (Y på kontrollen, K på datorn) så åker du förbi. Trycker du
      för tidigt hinner du inte, och trycker du inte alls krockar du. Det går också utan prylar.</p>`,
  },
];

/**
 * Shows the help over the screen, opened at a subject ('goal', 'map', 'steer', 'modes' or 'gadgets').
 * @param onClose called when it is closed, such as to go on with a race that was paused meanwhile
 */
export function showHelp(topic = 'goal', onClose = null) {
  markHelpSeen();
  document.querySelector('.help-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'help-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Så spelar du');
  overlay.innerHTML = `
    <div class="help-card">
      <header class="help-head">
        <h2>Så spelar du</h2>
        <button class="btn" data-help-close aria-label="Stäng">✕</button>
      </header>
      <nav class="help-tabs">${TOPICS.map((t) => `<button class="btn" data-topic="${t.key}">${t.title}</button>`).join('')}</nav>
      <div class="help-body"></div>
    </div>`;
  document.body.append(overlay);
  const body = overlay.querySelector('.help-body');
  const open = (key) => {
    const t = TOPICS.find((x) => x.key === key) ?? TOPICS[0];
    body.innerHTML = t.html;
    overlay.querySelectorAll('[data-topic]').forEach((b) => b.classList.toggle('chosen', b.dataset.topic === t.key));
  };
  overlay.querySelectorAll('[data-topic]').forEach((b) => b.addEventListener('click', () => open(b.dataset.topic)));
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (e) => {
    // The keys are for the help while it is open, not for a race behind it.
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey, true);
  overlay.querySelector('[data-help-close]').addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  open(topic);
  overlay.querySelector('[data-help-close]').focus();
}

/** True until the help has been opened once on this device: then the start screen points new players to it. */
export function isNewPlayer() {
  try {
    return !localStorage.getItem(SEEN_KEY);
  } catch {
    return false;
  }
}

function markHelpSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Private browsing: nothing is kept, which is fine.
  }
}
