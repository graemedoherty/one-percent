# Family 1% Quiz

A family-night quiz in the style of The 1% Club. Your Mac runs the game and shows it on the TV. Everyone plays on their own phone.

## Run it (first time)

1. Install Node.js 18 or newer from https://nodejs.org if you don't have it (`node -v` to check).
2. In Terminal, go into this folder and run:

       npm install
       npm start

3. On the Mac, open http://localhost:3000/host in a browser. Press F for full screen.
4. Put that browser window on the TV: connect with an HDMI cable, or use AirPlay (Control Centre > Screen Mirroring).
5. Players scan the QR code on the TV with their phone camera, enter a name and tap Join.

Everyone must be on the same Wi-Fi as the Mac. Guest Wi-Fi networks often block this, so use your main network. If phones can't connect, check the Mac's firewall isn't blocking Node (System Settings > Network > Firewall).

## Playing

- Up to 10 players. Each round the question shows on the TV and the answers show on the phones.
- Players have 1 minute by default (30s, 45s, 60s and 90s are in the lobby). Change it before you start.
- Most questions are open: players type their answer on their phone, then lock it in (like the show's answer pad). A few are multiple choice. Anyone who is wrong or doesn't answer is out. When everyone still in has locked in, the answer is revealed early.
- Typed answers are marked forgivingly: capitals, spaces, punctuation, a leading "the/a", numbers written as words ("ten" = 10) and one-letter typos in longer words are all fine.
- If someone typed a right answer that wasn't recognised, the TV shows what knocked-out players typed after the reveal. Click their name to let them back in.
- Questions get harder each round. After the reveal, the TV shows what % of 100 people would get it right, next to your family's actual result.
- Someone who loses connection (phone sleeps) rejoins automatically with the same name and keeps their answer.
- Every player has a podium and a spotlight on the TV for the whole game. After each question the answer is revealed, then wrong players' lights go out one by one. Press Space during that sequence to skip ahead.
- Phones show "Eyes on the TV..." until the lights-out sequence has finished, so nobody finds out they're out from their own screen.
- Music and sound effects are made in the browser (nothing to download). Browsers only allow sound after a click or key press on the host page, so click once or press Space when you start.
- Keys on the host screen: Space = start / next / skip, F = full screen, N = music on/off, M = sound effects on/off.

## Questions

There are 103 questions in `questions/*.json` (mostly open-answer, a few multiple choice), including 24 picture and brain-teaser puzzles (word and number grids, hole-in-paper cipher, stacking cards, rotations, counting shapes, digital clocks, closed loops, palindromes, hidden words and more).

An open (typed) question looks like this:

    { "id": "q50-07", "tier": 50, "text": "...", "input": "number", "answers": ["55"], "explanation": "..." }

`input` is `"number"` or `"text"`, and `answers` lists every accepted answer (the first is shown on screen). A multiple-choice question looks like this:

    { "id": "q50-07", "tier": 50, "text": "...", "options": ["A", "B", "C", "D"], "answer": 1, "explanation": "..." }

- `kind` (optional) names the style of puzzle, such as `letter-count` or `sequence`. A game never asks two questions of the same kind, so tag new questions to keep the mix varied.
- `tier` is the target % of people who get it right (90, 80, 65, 50, 30, 15 or 5).
- `answer` is the position of the right option, starting at 0.
- Picture questions can add `image` (a picture shown under the question) to either kind. Multiple-choice ones can also add, `optionEmoji` (an emoji above each answer) or `optionImages` (a picture for each answer). Pictures live in `questions/img/` and are referred to as `/qimg/name.svg`.
- Restart the server after editing. It checks every question on startup and tells you which one is wrong.
- Please check the answers yourself before game night.

### Making more picture puzzles

`node tools/make-visual-questions.js` redraws all the picture puzzles into `questions/visual.json` and `questions/img/`. It works out each answer with code (counting, overlaying, rotating) and stops if anything doesn't check out, so you can add your own puzzles to the script with confidence. Don't hand-edit `visual.json`; your changes would be overwritten the next time you run it. Put your own questions in a separate `.json` file.

### Trying specific questions

    QUESTIONS=v-clocks,v-overlay,v-rot-growing npm start

plays exactly those questions, in that order. Question ids are in the JSON files.

Your family's real results per question are saved in `data/stats.json`, and http://localhost:3000/api/stats shows them next to each target. Use that to re-tier questions over time.

## Options

    PORT=3001 npm start          # different port
    JOIN_HOST=192.168.1.20 npm start   # force the address shown on the QR code

## Test

With the server running (restart it first so it's empty), run `npm test` in a second Terminal window. It plays a full game with fake phones. `node test/marking.test.js` and `node test/open.test.js` check typed-answer marking and game flow without a server.

## Family portraits and the start screen

- Put portraits in `public/family/` (p1.jpg … p6.jpg) and list them in `family.json`. Add each person's `name` if you like; it just pre-fills the join box.
- On the phone, a player taps their face, then joins. Their portrait becomes their avatar everywhere. Guests who don't pick a face get an emoji.
- On the TV, every portrait runs along the bottom of the start screen: dim until that person joins, lit with their name once they do.
- The join QR code is white on transparent. Press **Q** on the host screen to switch to a standard black-on-white code if a phone camera struggles with it. The address is printed beneath it too.
- The host image is `public/img/host.png`.

## How a game runs now

- Always eleven rounds: 90%, 80%, 70%, 60%, 50%, 40%, 30%, 20%, 10%, 5%, then the 1% question. There are no settings on the start screen.
- Each round opens with a "Here is the 90% question" card, then the question. The 60-second bar is only a guide: the round ends as soon as everyone still playing has locked in an answer (or played a pass). If someone is slow, **Reveal now** or Space ends it.
- After the round: "Time's up", a long drum roll, then the answer and percentage, then the wrong players' lights go out one by one.
- Passes: everyone starts with one. A player can play it instead of answering to skip a question safely. It can't be used on the 1% question, and anyone who reaches the 1% with their pass unused keeps their stake even if they get it wrong (shown as "kept stake" in the results).
- Teams: on the phone, tick more than one face. That phone plays as one team under the names "Graeme & Ella", with one answer and one pass between them.
- Snow falls over every screen. Press Q on the TV for a black-on-white QR code.

## Auto-play demo (for testing the look and flow)

Open **http://localhost:3000/demo** on the computer running the game (or click "Demo" at the bottom of the start screen). Bot contestants, using the family portraits, play a whole game on the TV screen.

- Bots are removed again when the game returns to the start screen.
- For each contestant pick the round they get a question wrong in, or "Never (to the end)".
- Optionally pick the round they play their pass in.
- Speed: Normal (about the real pace, including the TV's reveal sequence) or Fast.
- Presets: staggered exits, everyone to the end, two reach the 1%, random.
- The game ends when one contestant is left, so choose two or more to the end if you want to see the 1% question.
- Demo games never change the saved question statistics. Esc / End game stops a demo.
