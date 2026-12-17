# Ctrl + Alt + Guess

A host-led emoji quiz for Online Interns and Offline Interns. The host runs the game board, and players use a shared link to join by name from their own devices.

## Run the game

1. Run `npm start` with Node.js installed. The project has no package dependencies.
2. Open http://localhost:3000 on the host computer and select **Host a game**.
3. Copy the player link and open it in one browser per team. Join under the first player's name, choose the team, and use **Add player** to register the rest of that team's roster. Keep the host board open separately. Individual players can still join from their own devices.
4. Once both teams have players, continue to the rules and practice question.

The local player link works for devices that can reach the host on its network. To include remote players, open the host board from a publicly reachable deployment. With no shared storage configured, local rooms last until the Node.js process stops. Refreshing a page keeps that browser's room membership.

The player link uses the origin of the host page and appends `/?room=ROOMCODE&join=1`. With a public deployment, share that link with both teams.

## Deploy multiplayer on Vercel

1. In Vercel Marketplace, connect an **Upstash Redis** database to this project and enable its credentials for **Production**. A database in one region close to the app is enough for the game.
2. Under the project's **Environment Variables**, check that the integration added `KV_REST_API_URL` and `KV_REST_API_TOKEN`. If you already have an Upstash database, the server also accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Use the token with write access.
3. Deploy the updated files. Start a fresh room on the production URL and use two separate browsers or browser profiles to join each team. Add another teammate to each roster from its own browser.

Vercel uses the shared room store for lobby membership, turn state, timers, and scores. Updates are atomic, and rooms expire after 24 hours without a successful update. Room codes created before Redis was enabled expire with the old deployment.

## Host a turn

The app draws a player from the active team's roster. It rotates through eligible players before drawing any of them again. Press **Start timer** after everyone can see the emojis. The selected player can submit directly, or the team typist can enter their answer using the shared browser. A correct submission scores automatically and closes the question. If time runs out, offer a steal to draw a player from the other team. During a tie-break, one selected player from each team can submit through their team's browser. The server awards the deciding point to the first correct submission it receives. If time runs out, advance to the next tie-break question.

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
