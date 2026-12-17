<<<<<<< HEAD
# Ctrl + Alt + Guess

A host-led emoji quiz for Online Interns and Offline Interns. The host runs the game board, and players use a shared link to join by name from their own devices.

## Run the game

1. Run `npm start` with Node.js installed. The project has no package dependencies.
2. Open http://localhost:3000 on the host computer and select **Host a game**.
3. Copy the player link and share it with both teams. Each player enters their name and picks a team. On the shared laptop, join as Offline Interns and use **Add another offline player** for each additional name.
4. Once both teams have players, continue to the rules and practice question.

The local player link works for devices that can reach the host on its network. To include remote players, run the app on a publicly reachable Node.js host and open the host board from that public address. Rooms run in server memory and last until the process stops. Browser refreshes rejoin the room on the same browser.

The player link uses the origin of the host page and appends `/?room=ROOMCODE&join=1`. With a public deployment, share that link with both teams. A Vercel deployment needs a shared room store with atomic scoring updates because the current in-memory rooms are tied to a single Node.js process.

## Host a turn

The app draws a player from the active team's roster. It rotates through eligible players before drawing any of them again. Press **Start timer** after everyone can see the emojis. The selected player submits guesses on their device while the timer runs. A correct submission scores automatically and closes the question. If time runs out, offer a steal to draw a player from the other team. During a tie-break, one selected player from each team can submit. The server awards the deciding point to the first correct submission it receives. If time runs out, advance to the next tie-break question.

Each clue labels its theme. Available points decrease as the timer runs, from 10 to 5 in Medium and 20 to 10 in Hard. A steal starts at 5 points in Medium and 10 in Hard, decreasing to 3 and 5. The server uses the time remaining when it receives the correct submission. A tie-break stays worth one deciding point.

| Key | Action |
| --- | --- |
| Space | Start, pause, or resume the timer |
| S | Offer a steal |
| R | Reveal the answer |
| N | Advance |
| H | Show or hide controls |
| F / M | Fullscreen / sound |

## Edit the question bank

Edit `questions.js`. Each entry contains a category, an emoji clue, and the answer. To accept alternate names or spellings, add an array of aliases as the fourth item. Matching ignores capitalization, punctuation, and spacing. Keep Medium and Hard at ten questions each, in alternating team order. Medium starts with Online and Hard starts with Offline. Restart the Node.js process to load changes before creating the event room.
=======
# Ctrl-Alt-Guess-
A simple guess the emoji game
>>>>>>> c535ca2cd13f7dd72454720f3f2fbb9b5cc83628
