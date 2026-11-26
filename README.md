# FTC Score Tracker

A local match clock, scoring console, spectator display, and leaderboard for a two-team robotics game.

## Run locally

With Node.js 22.12 or newer, run these commands from this directory.

```sh
npm ci
npm run build
npm start
```

Keep the local server running during the event. After installation and build, the tracker works without an internet connection.

| Page | Address |
| --- | --- |
| Display | [127.0.0.1:4173/display](http://127.0.0.1:4173/display) |
| Scoring | [127.0.0.1:4173/scoring](http://127.0.0.1:4173/scoring) |
| Admin | [127.0.0.1:4173/admin](http://127.0.0.1:4173/admin) |

Use the same browser profile and addresses for all three pages. You can open Display in a separate window and move it to a projector or second screen. Match data is saved in that browser profile. Use a browser with Web Locks support so multiple operator tabs can write safely.

The browser stores live scores and submitted match history in localStorage under the key `ftc-score-tracker` for `http://127.0.0.1:4173`. Use **Admin → Export CSV** to save a file of submitted results.

Use **Descore ball** or **Descore tip** below the scoring buttons to subtract that action’s configured points. A correction requires the team to have enough points.

### Match sounds

In **Scoring → Match controls**, click **Enable sounds** in the tab that will stay open during the match. A short beep confirms that audio is ready. **Mute sounds** releases audio so another Scoring tab can take over. Enable sounds again after reloading.

The app plays `ftc_match_start.mp3` at the start and `ftc_match_end.mp3` at zero. Both files are bundled for offline use from [src/assets](src/assets). Replace the files and rebuild to change the cues.

Submit a finished match to save both scores. You can then name and add either team’s score to the leaderboard. In Admin, clearing the leaderboard keeps history and allows individual matches to be restored.

In **Admin → Match history**, **Delete all matches** removes saved results and their leaderboard entries after confirmation.

In Admin, use **Appearance** to switch all tabs between Dark, Dark (offbrand), Navy, Light, and Light (offbrand). Dark uses black panels and aqua operator controls. Both offbrand options use red `#E94B4B` in place of hot pink. Navy uses teal panels on a navy base. Use **Points per action** to change the two scoring values or **Export CSV** to download all submitted match scores.

## Branding

Edit the brand palette at the top of [src/theme.css](src/theme.css). The themes use the exact palette swatches. The event logos are in [src/assets](src/assets) and use the variant appropriate for the current theme. Run `npm run build` to apply palette changes to the built app.

## Development

Run `npm run dev` for the development server or `npm test` for the rules and synchronization tests. The development server and built app use the same address so both can read the same saved match history.

See [Future improvements](FUTURE_IMPROVEMENTS.md) for the multi-device scoring plan and backup ideas.
