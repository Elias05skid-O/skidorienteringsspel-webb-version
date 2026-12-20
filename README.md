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
- Farten räknas ut automatiskt av underlag och lutning, som på datorn. Knappen *Fart −/+* (10–100 %, start 50 %) ändrar kraft och tempo på en gång: 10 % är kraft 10 % och tempo 2×, 100 % är kraft 100 % och tempo 16×. Nyp med två fingrar för att zooma.
- Ingen meddelanderuta i mitten av skärmen: pilarna vid kanterna visar var man trycker.

## SkiErg

Ansluts direkt med Web Bluetooth (inget Python behövs). Fungerar i Chrome och Edge på dator och Android. Kräver https (eller localhost). iPhone/iPad stöder inte Web Bluetooth.

## Nya banor

Banorna (`data/`) tas fram av Mac-projektet. Lägg in banan där som vanligt och kör sedan:

```
../Skidorienteringsspelet/tools/webb/exportera.sh
```

## Lägga ut på nätet

Mappen är en vanlig statisk webbplats utan byggsteg: den kan läggas på Netlify, Cloudflare Pages eller liknande direkt från Bitbucket.
