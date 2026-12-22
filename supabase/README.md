# Servern för konton, vänner och topplistan

Spelet sparar konton, vänner och tiderna på Dagens bana i ett gratis
[Supabase](https://supabase.com)-projekt. Utan projekt fungerar spelet som vanligt, men topplistan visar
bara ens eget bästa på den egna enheten.

## Sätta upp den (en gång)

1. Skapa ett konto på supabase.com och ett nytt projekt (gratisplanen räcker). Välj en region i Europa,
   till exempel Stockholm eller Frankfurt.
2. **SQL Editor → New query**: klistra in hela `schema.sql` och tryck **Run**.
3. **Authentication → Sign In / Providers → Email**: stäng av **Confirm email**. Spelarna loggar in med
   namn och lösenord, och ingen e-post skickas.
4. **Project Settings → API Keys**: kopiera **Project URL** och den publika nyckeln – **publishable**
   (`sb_publishable_…`) eller den äldre **anon public** – till `js/onlineConfig.js`. Den får synas – vad var och en får göra bestäms av reglerna i `schema.sql`. Den hemliga
   nyckeln (**secret** `sb_secret_…` eller **service_role**) ska aldrig in i spelet.
5. Lägg till projektets adress (`https://….supabase.co`) i `connect-src` i `index.html`.

## Hur det fungerar

- `profiles`: namnen. Ett konto får sitt namn när det skapas (triggern `make_profile`).
- `friendships`: vänförfrågningar. Man blir vänner när den andra säger ja, eller direkt om båda har frågat.
- `best_runs`: varje spelares bästa tid på varje Dagens bana, med mellantider och vägen man åkte (för
  *Kolla om*). Bara `submit_run` skriver här, och den sparar bara en bättre tid, och bara på banan som är
  sparad i `daily_courses`.
- `daily_courses`: Dagens bana som den lades. Den som öppnar dagens bana först lägger den i spelet och
  sparar den här (`pin_daily`), och alla andra åker exakt den, vilken version av spelet de än har. En tid
  från en annan bana (en gammal version av spelet) tas inte emot.
- `daily_wins`: antalet 🏆 per spelare: den snabbaste på varje Dagens bana får en när dagen är slut (svensk tid).
- `room_invites`: inbjudningar till rum (*Bjud in vänner*). Bara vänner kan bjuda in varandra, och bara
  genom funktionerna `send_invite`, `my_invites`, `answer_invite` och `invite_answers`. En inbjudan gäller i
  30 minuter.
- Alla får läsa topplistan och namnen. Ens vänskaper och inbjudningar syns bara för de två det gäller.

## Lägga till dagens bana på servern och 🏆 i ett projekt som redan finns

Kör `dagens.sql` en gång på samma sätt. Den rättar också Dagens bana 2026-12-22, som spelarna fick i olika
versioner.

## Tävla på alla banor

Kör `tavla.sql` efter `dagens.sql`. Då tar servern emot tider också från *Tävla* i *Spela själv*: en
topplista för varje riktig bana (samma tabell `best_runs`, med banans id).

## Lägga till inbjudningarna i ett projekt som redan finns

Har du redan kört `schema.sql` innan inbjudningarna fanns: kör `inbjudningar.sql` en gång på samma sätt
(**SQL Editor → New query** → klistra in → **Run**). Det går att köra den flera gånger.

Tiderna räknas i webbläsaren, så den som verkligen vill fuska kan skicka en påhittad tid. Servern kollar
bara att tiden och vägen ser rimliga ut. Tiderna går att ta bort i **Table Editor → best_runs**.
