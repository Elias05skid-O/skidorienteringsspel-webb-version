# Elias skidorienteringsspel – webbversion

Samma spel som Mac-appen, i webbläsaren. Fungerar på dator, surfplatta och telefon.

## Spela lokalt

```
cd Skidorienteringsspel-webb
python3 -m http.server 8000
```

Öppna http://localhost:8000. Med `?skierg=demo` i adressen får du en påhittad SkiErg att testa med.

## Styrning

**Dator** – som Mac-appen: klicka på kartan eller piltangenter/WASD, mellanslag, Q/E kraft, 1–0, +/− tempo, R, Esc, scrolla för zoom.

**Pekskärm**
- *Fri åkning*: styr med spaken nere till vänster. Hållet du drar åt (på skärmen) är hållet du åker, och ju längre ut desto fortare (upp till *Fart*). Släpp så stannar du.
- *Följ spåren* och *SkiErg*: tryck på vänster/höger del av skärmen för vänster/höger i nästa korsning, övre delen = rakt fram, nedre = vänd. Knappen *Åk/Stanna* ersätter mellanslag; i SkiErg-läget utan SkiErg är *Drag* ett drag.
- *SkiErg* och *Följ spåren* med en Xbox-kontroll (`readTrailPad` i `js/race.js`): höger spak åt höger = höger i nästa korsning, åt vänster = vänster, nedåt = vänd, uppåt = rakt fram; eller knapparna Y = höger, A = vänster, B = vänd, X = rakt fram. Varje drag med spaken räknas en gång (den måste tillbaka mot mitten innan nästa). Tryck på en knapp på kontrollen en gång så hittar webbläsaren den; SkiErg-banvalet visar om den är hittad. I en korsning med fem vägar (två åt samma håll) tar samma sida två gånger i rad (tangent, skärm eller kontroll) den inre av de två vägarna på den sidan (`Turn.LEFT2`/`RIGHT2` i `js/trailFollower.js`); i andra korsningar är två tryck som ett.
- I SkiErg-läget visar kameran sträckan som åks så stort som möjligt: åkaren, kontrollen och den snabbaste vägen dit längs spåren (`js/trailRoutes.js`) fyller den fria delen av skärmen (`ERG_FRAME_*` och `ergFrame` i `js/race.js`), så en väg till kontrollen syns alltid, också långa sträckor och vägar långt runt. När ingen korsning är kvar före kontrollen glider nästa sträcka (kontrollen och en väg dit) in också. Knappen ⛶ längst upp till höger, eller F, ger helskärm.
- När man följer spåren (Följ spåren och SkiErg) tas en kontroll eller ett mål som ligger utanför spåren (som målet på Lillehammerkartan) från närmaste ställe på spårnätet där starten ligger.
- Farten räknas ut automatiskt av underlag och lutning, som på datorn. Knappen *Fart −/+* (10–100 %, start 50 %) ändrar kraft och tempo på en gång: 10 % är kraft 10 % och tempo 2×, 100 % är kraft 100 % och tempo 16×. Nyp med två fingrar för att zooma.
- Ingen meddelanderuta i mitten av skärmen: pilarna vid kanterna visar var man trycker.
- Ingen rubrikrad: kartan tar hela skärmen. *Börja om* och *Välj en annan bana* ligger under ☰ uppe till höger, och precis till vänster om den finns en egen helskärmsknapp. Safari på iPhone kan inte visa helskärm, så där förklarar knappen hur man lägger spelet på hemskärmen; öppnat därifrån fyller det hela skärmen (och knappen syns inte).

Alla åker ungefär 19 % fortare än banans grundfarter (10 %, 3 % och 5 % till; `SPEED_FACTOR` i `js/race.js`). Lutningen räknas på alla underlag, även när man genar: uppför 12 % går ungefär hälften så fort som på plant, nedför 12 % ungefär 1,5 gånger så fort.

Startskärmen visar alla sätt att spela direkt: *Spela själv*, *Xbox-kontroller*, *Spela på distans* och *SkiErg*, och dessutom en snabbknapp till dagens bana.

I *Spela själv* väljer man på en riktig bana *🏋️ Träna* eller *🏆 Tävla* (`showCompete` i `js/main.js`). Träna är som vanligt: man ställer in fart och tempo själv och kan välja Följ spåren. Tävla körs som Dagens bana: fri åkning med samma fart, tempo och åkare för alla (Följ spåren är grå), och den inloggades bästa tid kommer med på banans egen topplista, som visas under kartan med *Kolla om*. Servern tar emot tiderna när `supabase/tavla.sql` är körd. Slumpade nya banor har ingen topplista, eftersom de blir olika varje gång.

I banvalet öppnar *🎲 Slumpa bana* ett val. *En av banorna* är en riktig tävlingsbana på måfå. *En ny bana* är en bana som spelet lägger själv, med distans och karta på måfå.

*📅 Dagens bana* är en bana om dagen, samma för alla. Den är en sprint, en medeldistans eller en långdistans, med 33 % chans för varje, vald från datumet (`dailyKind` i `js/dailyCourse.js`). Startskärmen visar vilken det är i dag. Den körs på exakt samma villkor överallt där den går att spela – själv, med Xbox-kontroller och i rum (`DAILY_SETTINGS` och `fairSettings` i `js/topplista.js`, `fair` i `js/race.js`): fri åkning, normal fart, tempo 4× och kraft som inte går att ändra, inga prylar, ingen boost och ingen knuff, vanlig karta (inte spegelvänd), standardåkaren (de valda åkarnas egna farter räknas inte) och inga motionärer. I banvalet låses valen av prylar, fart och karta när Dagens bana är vald. Med SkiErg går den inte, eftersom farten där kommer från ens egna drag. Tiden kommer med på topplistan var man än åker, om den är ens bästa och man är inloggad (`saveDailyRun` i `js/topplista.js`): själv, i ett rum (var och en med sitt eget konto) och med Xbox-kontroller, där Spelare 1 är kontot som är inloggat på enheten.

Dagens bana är exakt samma bana för alla. Den som öppnar den först lägger den i spelet och sparar den på servern (`daily_courses`, `loadGenerated` i `js/dailyCourse.js`), och alla andra hämtar den därifrån. Annars kunde två spelare med olika versioner av spelet få olika banor, eftersom en ny version lägger banor på ett annat sätt (det hände 2026-12-22). Servern tar bara emot tider på den sparade banan. Utan internet läggs banan i webbläsaren, men då kommer tiden inte med på topplistan.

Startskärmen visar dagens topplista under knappen för Dagens bana: de 5 snabbaste (och en själv om man är längre ner), med antalet 🏆, och vilka som har vunnit flest. Ett klick öppnar Dagens bana med hela topplistan (`showStartTopplista` i `js/main.js`).

🏆 Den som har snabbaste tiden på Dagens bana när dagen är slut (svensk tid) vinner en pokal. Topplistan visar hur många pokaler var och en har, och under den finns *Flest vunna dagens banor* (`daily_wins` i `supabase/dagens.sql`).

Under Internationella 2027 finns *Förberedelser Lillehammer VM*. Den har ingen egen bana: banvalet visar Sprint, Medeldistans och Långdistans, och varje klick lägger en ny bana på Lillehammers spårsystem runt Birkebeineren skistadion. Kartan och spåren kommer från arrangörens OCAD-fil (`mapOnly` i katalogen, se Mac-projektets `tools/ocad/README.md`).

Banorna som spelet lägger efterliknar de riktiga banorna i spelet (`KINDS`):

| Distans | Fågelvägen | Kontroller | Inlopp (vanligt) | Kartor |
|---|---|---|---|---|
| Sprint | 2,4–3,6 km | 8–13 | ca 125 m | 1 |
| Medeldistans | 5–9 km | 14–20 | ca 140 m | 1 |
| Långdistans | 14,8–18,5 km | 22–30 | ca 115 m | 1–4, så många som behövs |

Måtten kommer från de 28 riktiga banorna i spelet: längd, antal kontroller, andelen korta, mellanlånga och långa sträckor, hur lång första sträckan är och inloppet. Långdistanserna får fler korta sträckor och en lång första sträcka. Långdistans läggs bara på kartor där spåren når minst 3,8 km tvärs över.

Långdistansen kan tryckas på flera kartor, och spelet visar en del i taget, som vid riktiga kartbyten (Svenska cupen 2026 hade tre och fyra kartor). Sträckor korsar aldrig varandra på samma karta, så med fler kartor får hela banan plats: alla kontroller och hela längden. Spelet provar en karta och två kartor, och tre eller fyra bara om kontroller ändå fick strykas. Varje extra karta och varje struken kontroll kostar i poängen (`EXTRA_MAP_COST`, `MISSING_CONTROL_COST`), så en karta till används bara när den ger en bättre bana. Sträckor på olika kartor får korsa varandra eftersom de aldrig syns samtidigt.

Sista kontrollen väljs först, nära målet, som när en banläggare planerar inloppet. Banan läggs sedan mot den: kontrollerna dras hemåt i tid, och den tredje sista väljs bara om det finns en näst sista som fungerar mot den sista. Om ingen korsning ligger så nära målet (ett mål ute vid kanten av spåren, som i Arvidsjaur) blir inloppet så kort som kartan tillåter. Ett mål eller en start på en lös spårbit kopplas till spårnätet.

`measureLayout` i `js/dailyCourse.js` mäter en bana som banläggaren ser den: längd, sträckor, vägval, omvägar, svängar, korsningar, sträckor genom andra kontroller, inlopp och hur mycket av kartan som används. Med den har spelets banor jämförts med de riktiga på samma kartor (4 banor per karta). Spelets banor ligger nu nära de riktiga i längd, antal kontroller, sträckornas variation, inlopp och första sträckan, med lite mer vägval och utan korsningar.

Dagens bana går runt platserna (tävlingarna; H21 och D21 är samma karta), se `chooseDailyMap`: varje dag får den plats som väntat längst, av dem med ett tillräckligt stort spårnät för dagens slag (`trailKm` i katalogen, från exporten), så alla platser kommer i tur och ordning och ingen två dagar i rad. På platsen tas kartan från en tävling av samma slag först. Slumpade banor tar en karta på chans, samma slag först. Den tryckta banan tas bort från kartbilden (`js/eraseWorker.js`). Start och mål är tävlingens.

Kontrollerna sätts i spårkorsningar som klarar en hård kontroll, så att ingen kontroll hamnar ute i ingenstans:
- bara riktiga spår räknas: en bit av spårnätet där under 85 % ligger på spår på kartan (en gissad förbindelse över öppen mark) tas bort
- minst tre spår som är minst 15 m långa möts i korsningen (mätt fram till nästa korsning, och en korsning som kartläsningen delat i flera noder räknas som en)
- korsningen hänger ihop med starten och målet över spår (inte en lös spårbit ute i terrängen)
- det finns minst 450 m spår inom 120 m runt kontrollen
- kontrollen ligger en bit in från kartans kant

Spelet provar 60 banor och behåller den bästa. Det här räknas som bra:
- korta, mellanlånga och långa sträckor om vartannat, där långdistansen har fler långa
- vägval, alltså två ungefär lika snabba vägar med backarna inräknade
- ingen kontroll på eller vid en annan sträcka
- att den snabbaste vägen inte går genom en annan kontroll
- att ingen sträcka börjar tillbaka samma väg
- inga sträckor som korsar varandra på samma karta, inte heller inloppet (hittas ingen sådan bana lättar spelet på de andra reglerna och provar sedan färre kontroller)
- att banan sprids över kartan

Id:t räcker för att alla i ett rum ska få samma bana: `dagens-sprint-ÅÅÅÅ-MM-DD`, `slump-medel-<tal>` eller `slump-lang-<tal>@<kartans id>` (en ny bana på en viss karta, som Lillehammer).

**Kameran** (`cameraTarget` i `js/race.js`) vrider kartan så att sträckan pekar uppåt och ramar in åkaren och nästa kontroll i den del av skärmen som inga rutor täcker (tiden, sträcktiderna, hjälpraden och knapparna mäts var halva sekund). Åkaren hålls alltid en bit in från kanterna av den ytan, så hen hamnar aldrig under en ruta eller utanför skärmen, och kameran håller sig till kartan. När 45 % av sträckan är kvar (minst 150 m) börjar kameran ta med kontrollen efter, så att man hinner läsa in sig på nästa sträcka. Efter stämplingen vrids kartan lugnt till den nya sträckan.

**Spårhjälp** (alla lägen där man genar: fri åkning, Xbox-läget och på håll): står man på ett spår och styr ungefär åt spårets håll (inom 40°) följer man spåret – och fortsätter följa det så länge man styr inom 60° från det –, även i kurvor och åt det håll spaken pekar i korsningar. Styr man tydligt åt ett annat håll lämnar man spåret. Klickar man på kartan går man rakt dit. Se `js/trailAssist.js`.

## Flerspelarläge

*Spela som spel* → *Spela mot andra* → *Spela flera med kontroller*: välj bana, anslut 1–8 Xbox-kontroller (tryck A för att gå med; Chrome visar dock högst fyra kontroller, så fler än fyra kräver Mac-appen eller en annan webbläsare) och skärmen delas, en del per spelare. Fri åkning, samma fart för alla, gemensam start efter nedräkning. Topplistan överst visar vem som var först till den senaste kontrollen och hur långt efter de andra är. I banvalet väljs, som för rummen, med eller utan prylar, spelfart (långsam, normal, snabb) och spegelvänd karta. Med prylar blinkar några kontroller guld och ger en pryl, X använder den och Y knuffar (eller snor med trasig stav eller skida) den som åker bredvid; reservutrustningen finns på kartan. Se `js/padGadgets.js`.

Kontrollen: vänster spak = åkriktning, höger spak = vrider kartan (zoomen sköts automatiskt), RT = gas, LT = broms, A = boost (laddas upp på 30 s, 5 s, 50 % snabbare), ☰ = meny (Fortsätt, Starta om, Välj ny bana, Avsluta). Kontrollerna läses med webbläsarens Gamepad-API; webbläsaren visar en kontroll först när en knapp på den har tryckts medan sidan är öppen. 
*Spela mot andra* → *Spela flera på håll*: var och en spelar på sin egen telefon eller dator. Välj *Skapa rum* (du väljer bana och startar loppet) eller skriv in rumskoden och välj *Gå med*. Namnet skrivs i *Välj spelare* i väntrummet; den som är inloggad heter sitt kontonamn från början, och den som inte skriver något heter annars ett tresiffrigt nummer. Att välja åkare med egna styrkor kommer senare (det står så i *Välj spelare*); alla har standardfart. Länken *Dela länk till rummet* öppnar spelet med koden ifylld (`?rum=K7MX`).

*👥 Bjud in vänner* i väntrummet visar ens vänner (man måste vara inloggad). *Bjud in* skickar en fråga till vännen, och listan visar svaret: väntar, har tackat ja, tackade nej (då kan man fråga igen) eller är i rummet. Vännen ser en ruta överst var hen än är i spelet: *Gå med* tar hen direkt in i rummet, *Avböj* tar bort frågan. Spelet tittar efter inbjudningar var 15:e sekund medan man är inloggad och sidan syns. En inbjudan gäller i 30 minuter. Inbjudningarna går genom servern (`room_invites` i `supabase/schema.sql`), och bara vänner kan bjuda in varandra. Fri åkning med samma fart för alla, styrs som när man spelar själv. När man har gått i mål kan man trycka *Titta på de andra* och bläddra mellan dem som fortfarande åker (◀ ▶). Ledaren kan byta bana utan att lämna rummet: *🔁 Byt bana* i väntrummet, eller *Nytt spel* under ☰ efter ett lopp. Ledaren kommer till banvalet, där rummets bana och inställningar redan är valda, och de andra väntar i rummet med raden "Ledaren väljer en ny bana …" (den som håller på i *Välj spelare* blir inte avbruten). När ledaren har valt ser de andra *Ny bana!* och banan laddas hos dem; går ledaren tillbaka utan att välja blir banan som den var. Alla stannar kvar i rummet med sina namn och åkare. Har inte alla gått i mål måste ledaren bekräfta att loppet avbryts.

I banvalet väljer ledaren fart (*Långsam* = samma fart som när man åker själv, *Normal* 9,5 % snabbare än det, *Snabb* ytterligare 15 % snabbare; `js/gameSpeed.js`), *Vanlig karta* eller *Spegelvänd* (allt vänt vänster–höger, `js/mirror.js`) och *Utan prylar* eller *Med prylar*. Med prylar finns en BOOST-knapp som laddas upp på 30 s (5 s, 50 % snabbare) och ett prylfält. Ungefär var tredje kontroll blinkar guld och ger en pryl om fältet är tomt (slumpat av ledaren vid start, samma för alla, aldrig de två sista och aldrig två i rad). Tryck på fältet för att använda prylen; på dator B = boost, G = pryl. *Prylar – vad de gör* i väntrummet och under ☰ visar listan:
- 💩 *Bajsa i spåret* – 5 s brunt streck efter dig som alla ser och som ligger kvar loppet ut; den som åker i det får halva farten tills 3 s efter att den kommit ur det.
- 🚜 *Frans Wickbom kör upp spår* – 20 s: där du genar blir det ett grönt streckat spår med smalspårsfart, som alla kan använda loppet ut (och som spårhjälpen följer).
- 🎿 *Valla skidorna med fluor* – du står still 2 s och vallar, sedan +70 % fart som avtar till inget under en minut.
- 🛑 *Bromsslada* – 5 s med 10 % lägre fart, men spåret du åker i blir gult: för de andra är det som om spåret inte fanns (genfart).
- ❄️ *Snöboll* – kastas på den som leder, som står still i 5 s; ledaren kan inte få den.

🤜 *KNUFFA* (med prylar, ovanför BOOST; på dator K) går bara när någon åker inom 10 m. Varje tryck har 15 % chans att knuffa omkull den närmaste, som ligger still 1–5 s och kan bryta staven (1 på 4, −7 % fart) eller skidan (1 på 10, −20 %); båda av ger halva farten, loppet ut. Den som ligger kan inte knuffas igen. Regler och siffror i `js/online/push.js`.

✋ *SNO*: med trasig stav eller skida blir KNUFFA till SNO. Varje tryck nära en annan spelare (inom 10 m) har 10 % chans att sno en hel stav eller skida, som den andra måste ha hel; då får den andra den trasiga och blir långsam i stället. Från en motionär är chansen 25 %.

*Reservutrustning*: ledaren slumpar vid start tre platser på spår nära banan (`js/online/spares.js`), ritade med IOF:s symboler för skidorientering (ISSkiOM 720.1 lila prick på spåret och 720.2 gaffel bredvid). Den som passerar en (inom 8 m) med något trasigt får nytt, och farten blir som vanligt.

Prylarna finns i `js/online/gadgets.js` (en post per pryl: `use`, `hit` för sådana som träffar andra, och `weight(placering)` för hur troligt det är att få den – just nu lika för alla utom snöbollen). Streck på kartan: `js/online/marks.js`.

I väntrummet har alla knappen *Välj spelare*; startar ledaren medan någon väljer så startar loppet ändå. Topplistan överst, de andra syns som genomskinliga pilar med namn, och ☰ i hörnet har *Lämna rummet*.

Telefonerna pratar direkt med varandra (WebRTC) via [PeerJS](https://peerjs.com) (`js/vendor`, se README där); PeerJS gratisserver används bara för att de ska hitta varandra. Med `?net=local` i adressen pratar flikar i samma webbläsare med varandra i stället, för att testa utan internet.

Koden för *på håll*:
- `js/net/` – hur enheterna pratar (`transport.js` beskriver gränssnittet; PeerJS eller lokalt).
- `js/online/protocol.js` – meddelandena och kontrollen av allt som kommer från andra enheter.
- `js/online/room.js` – rummet: ledarens enhet (`HostRoom`) tar emot alla och skickar vidare; de andra (`GuestRoom`) ser likadana ut för skärmarna.
- `js/online/onlineFlow.js` – skärmarna (skapa, gå med, väntrum), `js/online/onlineGame.js` – loppet, `js/online/rules.js` – reglerna (antal spelare, nedräkning …).
- `js/profile.js` – vad en åkare är bra på (faktorer mot standardåkaren: spårtyp, uppför, nedför).
- `js/skiers.js` – åkarna i *Välj spelare*: inga än ("kommer senare"). En ny åkare är en rad här, t.ex. `makeProfile({ id: 'ulf', name: 'Ulf', uphill: 1.1, downhill: 0.95 })` = 10 % snabbare uppför och 5 % långsammare nedför. Utan vald åkare: standardfart och ens eget namn.
- `js/dailyCourse.js`, `js/eraseWorker.js` – banor som spelet lägger själv (Dagens bana, Slumpa ny bana).
- `js/trailBots.js` – motionärerna på bredspåren.
- `js/padGadgets.js` – prylar, knuffa/sno och reservutrustning i Xbox-läget (allt på samma enhet; använder samma regler som rummen i `js/online/`).
- `js/effects.js` – tillfälliga fartändringar (boost, senare prylar vid kontroller). Loppet har `addSpeedEffect()` och `onPunch`.
- Prylar som påverkar andra: `room.sendEvent(till, händelse)` skickar något till en spelare (eller `'all'`), som får det med `room.on('event', …)`.

## SkiErg

Ansluts direkt med Web Bluetooth (inget Python behövs). Fungerar i Chrome och Edge på dator och Android. Kräver https (eller localhost). iPhone/iPad stöder inte Web Bluetooth.

## Nya banor

Banorna (`data/`) tas fram av Mac-projektet. Lägg in banan där som vanligt och kör sedan:

```
../Skidorienteringsspelet/tools/webb/exportera.sh
```

## Lägga ut på nätet

Mappen är en vanlig statisk webbplats utan byggsteg: den kan läggas på Netlify, Cloudflare Pages eller liknande direkt från Bitbucket.

## Motionärer och bredspår

I flerspelarläget (Xbox-kontroller och på distans) åker motionärer runt på sträckor som är helt bredspår (minst 90 % av punkterna) (`js/trailBots.js`). I Xbox-läget, där skärmen är delad, är de färre (40 %) och lite mindre. De svänger slumpvis i korsningarna och åker 9–15 km/h. Åker man in i en krockar man och står still, längre ju fortare man åkte: 1 s nästan stilla, 2 s i 15 km/h och högst 3 s från 30 km/h (`BOT_RULES.crashSeconds`). Har man en trasig stav eller skida kan man sno en hel från en motionär med SNO-knappen (Y på kontrollen), med 25 % chans per tryck. Man kan alltid ta sig förbi en motionär: när en är på väg in i en får den en gul ring, och i rätt ögonblick, precis innan krocken (de sista 0,6 sekunderna), blir ringen grön med texten *SMIT FÖRBI*. Ett tryck på SNO-knappen då (Y på kontrollen, K på datorn, eller knappen *💨 SMIT FÖRBI* nere till höger, som syns även utan prylar) tar en förbi. Trycker man för tidigt står det *För tidigt!* och knappen vilar en kort stund; trycker man inte alls krockar man som förut (`BOT_RULES.dodge` i `js/trailBots.js`, `dodge` i `js/race.js`). Var motionärerna är beror bara på banan och tiden, så alla i ett rum ser dem på samma ställen utan att något skickas.

Spårhjälpen (`js/trailAssist.js`) är lite starkare på bredspår än på smalspår, så att de är lite lättare att följa men lätta att gena ifrån. På bredspår tar den tag på upp till 10 m avstånd (smalspår 7 m), börjar följa när man styr upp till 52° snett (40°), släpper vid 72° (60°) och drar tillbaka till mitten lite hårdare.

## Inför en förstapersonsvy

Tanken är att spelet senare ska kunna visas ur åkarens ögon, med en animation av åkningen, kanske först för en bana. Därför hålls det som händer skilt från hur det ritas:
- **Åkaren:** `race.status()` ger plats, riktning och tid.
- **Motionärerna:** `TrailBots.at(sekunder)` ger plats, riktning och färg för varje motionär.
- **Terrängen:** banan (`Course`) ger höjd (`heightAt`), spårtyp (`trailAt`) och spårnätet (`graph`).

En förstapersonsvy kan alltså läsa samma uppgifter som kartvyn utan att ändra spelets regler.

## Snabb start

Vid start laddas bara det som behövs för startskärmen och för att åka själv. Spel på distans
(`js/online/…`, PeerJS) och Xbox-läget (`js/multiplayer.js`, `js/padGadgets.js`) laddas först när man väljer
dem. `index.html` förladdar startens moduler med `<link rel="modulepreload">`, så att de hämtas samtidigt och
inte en i taget. Lägger du till en `import` i en av de modulerna, lägg till filen i listan där också.

## Grönt rutnät

Det gröna rutnätet på kartan (ett stort preparerat område, som vid stadion och målet på Lugnet i Falun) känns igen av Mac-spelets kartläsning (`SkiAreas.java`): de många små hålen mellan de tunna gröna strecken, tätt ihop. Exporten skriver in det i `trails.png` (grått 40 och 160), och `freeSkiingAt` i `js/course.js` ger brett spår där. Så när man genar (fri åkning, Xbox-kontroller) går det lika fort som på bredspåren; i Följ spåren och med SkiErg läses kartan som förut.

## Pokaler

- 🏆 för varje Dagens bana man vann (snabbast när dagen var slut, `daily_wins()`).
- 🥇 banrekord för varje riktig bana där man har snabbaste tiden i Tävla (`course_leaders()` i `supabase/tavla.sql`); en för varje bana man leder, och den försvinner om någon slår tiden.

Båda visas efter namnet i topplistorna och hos vännerna, och under *Mina pokaler* i 👤 Konto, med vilka banor man leder. På startskärmen står de med flest av varje.

## Testversionen

Nya saker provas först på testversionen, en egen kopia av spelet på en egen adress (ett eget GitHub-repo med GitHub Pages: https://elias05skid-o.github.io/skidorienteringsspel-webb-version-test/). Den riktiga sidan uppdateras först när det fungerar.

- Grenen `test` i det här repot är det som provas. Den skickas till testsidan med `git push test test:main`.
- Fungerar det: in i `main` (`git checkout main && git merge test`) och upp till den riktiga sidan (`git push github main` och `git push origin main`).
- Testversionen (`js/site.js`, känns igen på adressen, eller `?testversion` lokalt) har samma server som det riktiga spelet och ser samma topplistor, konton och vänner, men den sparar inga tider på topplistan och lägger aldrig ut dagens bana på servern (en bana från en oprövad version skulle bli allas för dagen). Den visar *TESTVERSION* i hörnet och "TEST" i fliken.

## Musik

Spelet har en egen skön lofi-låt (`js/music.js`), som spelet gör själv med webbläsarens ljud (Web Audio): varma elpianoackord med sjuor, djup bas, mjuka trummor med swing och en enkel melodi med eko, 16 takter i 84 slag i minuten som går runt. Inga ljudfiler, så den är helt egen och laddas direkt. Den börjar vid första trycket (webbläsare spelar inget ljud innan dess). 🎵/🔇 på startskärmen (uppe till vänster) och i banvalet stänger av och sätter på den, liksom M på tangentbordet och *Musik på/av* i ☰-menyn i loppet på mobil. Valet sparas på enheten. På iPhone hörs den inte när ljudlöst-knappen är på.

## Hjälp för nya spelare

*❓ Så spelar du* (`js/help.js`) finns på startskärmen, i banvalet och i loppet (under loppet pausas spelet så
länge hjälpen är öppen). Första gången visar startskärmen en gul ruta, *Ny här?*, som leder dit.

## Konton, vänner och topplista

Dagens bana har en topplista (`js/topplista.js`). Banan körs bara i Fri åkning, med samma fart för alla
(samma som Normal i flerspelarläget), med fast kraft och tempo, och vägen man åker spelas in var 0,5 s. Vid mål sparas tiden. Topplistan under
kartan visar alla som kört banan, snabbast först. Ens vänner har ★ och ens egen rad är blå.
*▶ Kolla om* (`js/replay.js`), under banans topplista och på startskärmens topplista, spelar upp allas
snabbaste åkningar samtidigt på kartan. På datorn står listan med åkarna bredvid kartan; på
mobilen, där den skulle täcka spåren, har kartan hela skärmen med bara ett litet ✕ och en rad längst ner
(spela/pausa, tid, hastighet ×5–×60 som man trycker sig igenom, och − + på datorn). Tryck på en åkare för att
följa hen, bredvid för att sluta; dra för att flytta, scrolla eller nyp för att zooma.

Konton och vänner (`js/account.js`) kräver ett Supabase-projekt, se `supabase/README.md`. Tills
`js/onlineConfig.js` är ifylld sparas ens bästa tid bara på den egna enheten.

Motionärerna är färre (en per 550 m bredspår, högst 18) och ritas i 80 % storlek (50 % i Xbox-läget).

## Dåliga kartor förbättras

Är en kartbild grov (ingen finare original­bild finns) gör exporten den skarpare kartan, `map-detail.jpg`, 3 gånger så
stor i stället för 2, och ger varje ny pixel den närmaste av originalets egna färger runt den (`MapDetail.snap` i
Mac-spelet). Kartor består av rena färgytor, så kanterna blir rena i stället för suddiga. Det görs alltid,
för alla banor. Dagens bana suddar bort den tryckta banan även från den skarpare kartan
(`js/eraseWorker.js`), med de bleka lila kanterna och förbjudna områden.

Sprintbanor (riktiga och dagens/slumpade sprint) går 5 % fortare överallt, i alla spellägen (`SPRINT_SPEED` i
`js/race.js`).
