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
| Display Timer | [127.0.0.1:4173/display-timer](http://127.0.0.1:4173/display-timer) |
| Scoring | [127.0.0.1:4173/scoring](http://127.0.0.1:4173/scoring) |
| Admin | [127.0.0.1:4173/admin](http://127.0.0.1:4173/admin) |

On another device connected to the same network, replace `127.0.0.1` with the host laptop’s local IP address, for example `http://192.168.1.50:4173/scoring`. Any device that can reach the tracker can start a match, score, and use Admin. All open pages share the same timers, scores, history, and settings.

On Scoring, choose **Open Display Timer** to open the spectator screen with Red and Blue countdowns. Use **Start Red Timer** and **Start Blue Timer** under each team’s scoring buttons. Each countdown can be paused, resumed, or reset independently.

In **Admin → Timer duration**, enter the starting time in seconds and select **Save duration**. The default is `60` seconds. The setting applies to the match clock and both team timers. Running and paused countdowns keep their original timing.

The server saves match data and settings in `data/lan-state.json`. When upgrading from browser storage, open the tracker in the original scoring browser at its original address before making any changes. The server imports that browser’s saved data on first use. Use **Admin → Export CSV** to download submitted results.

Use **Descore ball** or **Descore tip** below the scoring buttons to subtract that action’s configured points. A correction requires the team to have enough points.

### Match sounds

On the device connected to the speakers, click **Unmute sound** on Display or Display Timer, or **Enable sounds** under **Scoring → Match controls**. A short beep confirms that audio is ready. The enabled page plays cues for timers controlled from any device. Enable sounds again after reloading.

The app plays `ftc_match_start.mp3` when the match clock starts and `ftc_match_end.mp3` when the match clock, Red timer, or Blue timer reaches zero. Timers that finish together play one horn. Both files are bundled for offline use from [src/assets](src/assets). Replace the files and rebuild to change the cues.

Submit a finished match to save both scores. You can then name and add either team’s score to the leaderboard. In Admin, clearing the leaderboard keeps history and allows individual matches to be restored.

In **Admin → Match history**, **Delete all matches** removes saved results and their leaderboard entries after confirmation.

In Admin, use **Appearance** to switch all tabs between Dark, Dark (offbrand), Navy, Light, and Light (offbrand). Dark uses black panels and aqua operator controls. Both offbrand options use red `#E94B4B` in place of hot pink. Navy uses teal panels on a navy base. Use **Points per action** to change the two scoring values or **Export CSV** to download all submitted match scores.

## Branding

Edit the brand palette at the top of [src/theme.css](src/theme.css). The themes use the exact palette swatches. The event logos are in [src/assets](src/assets) and use the variant appropriate for the current theme. Run `npm run build` to apply palette changes to the built app.

## Development

Run `npm run dev` for the development server or `npm test` for the rules and synchronization tests. The development server and built app use the same port and data file.

See [Future improvements](FUTURE_IMPROVEMENTS.md) for backup and event rehearsal ideas.
