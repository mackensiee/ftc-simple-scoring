# Future improvements

## Multi-device scoring on the local network

Use one event laptop to host the tracker. A phone or tablet can run Scoring, while the projector laptop or another connected device runs Display. The devices need to be able to reach each other on the venue network. The laptop can host the app and its assets without internet access.

| Page | Example address |
| --- | --- |
| Display | `http://192.168.1.50:4173/display` |
| Scoring | `http://192.168.1.50:4173/scoring` |
| Admin | `http://192.168.1.50:4173/admin` |

Replace `192.168.1.50` with the host laptop's local IP address. For a layout check before building LAN mode, run `npm run build` and `npm start -- --host 0.0.0.0` on a trusted network. The current app serves pages from the laptop and keeps match state within each browser. Shared scoring needs the server changes below. [Vite preview host options](https://vite.dev/config/preview-options#preview-host), [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API)

### Build order

1. Serve the existing pages and bundled assets from a small Node.js server listening on the venue network. Keep the laptop awake during the event and give it a stable local address.
2. Move the live scores, timer, settings, and match history to the server. Reuse the current scoring rules. Persist state to a local SQLite file under `data/`, validate writes on the server, and deduplicate requests so a retry can't add points or submit a result twice.
3. Send score and admin actions over HTTP and stream committed state to the pages with server-sent events. On reconnect, load the latest snapshot. Use a server-owned timer deadline so all displays count down against one clock. Assess browser Web Locks during the transition since a regular HTTP LAN address lacks the secure context that the current browser lock relies on. [Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events), [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)
4. Provide read-only access to Display and require authorization for Scoring and Admin. Let the operator designate one device to play both match sounds, such as the laptop connected to the speakers.
5. Import saved history and settings from the current browser. Rehearse on two physical devices and verify simultaneous scoring, countdown sync, reconnection, and CSV export.

### Remote access

If people need to connect from outside the venue network, host the shared server over HTTPS with sign-in for Scoring and Admin. Decide who should be able to view Display.

## JSON backup and restore

Add an Admin option to export a versioned `ftc-backup-*.json` file with the current match, history, leaderboard settings, point values, and appearance setting. Validate the file and confirm the restore before changing saved state. Use the same format for a one-time import into LAN mode. Keep CSV export for reporting match results.

## Event rehearsal

Run a full practice match on the event laptop, projector, and speakers with internet access turned off. Check score and timer readability from the back of the room, verify both sound cues, correct an accidental score, and submit and export the result.
