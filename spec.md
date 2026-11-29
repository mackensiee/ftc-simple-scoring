# FTC Score Tracker

## 1. Project Overview

FTC Score Tracker is a local web application for tracking scores during a simple two-team robotics game.

The application allows users to:
- Record points for either team at any time.
- Display live match information.
- Maintain a leaderboard of the highest-scoring teams.
- Optionally name and add individual team scores to the leaderboard after a match.
- View and manage historical match results.

The application has four pages:

1. **Display Page** – Shows the current match, live scores, timer, and leaderboard.
2. **Display Timer Page** – Shows independent Red and Blue countdowns in the live score panels, using the spectator branding and leaderboard.
3. **Scoring Page** – Allows users to control the timers, update scores, submit matches, and optionally add named scores to the leaderboard after a match.
4. **Admin Page** – Allows administrators to view, edit, and manage match history and leaderboard data.

Each page should be accessible through its own URL route and should be capable of running in a separate browser tab or window.

All pages must share the same application data and synchronize changes in real time.

One device hosts the application on the local network. Any device that can open the tracker can use Scoring and Admin, including starting matches. The application runs without a remote database, cloud service, or internet connection.

## 2. Game Rules and Scoring

Each match consists of two competing teams:

- Red Team
- Blue Team

Live teams are identified by colour. Team names stay blank for each match and can be entered for individual performances after the match.

Teams can score points through two actions:

| Action | Default points |
|---|---:|
| Score a ball | 1 |
| Tip the hive | 20 |

Both values are configurable in Admin as nonnegative whole numbers. A change applies to scoring actions saved after the change and preserves scores already recorded.

Operators can also descore a ball or hive tip to subtract its configured value. A correction requires enough points on that team's score.

### Match Rules

- Each match uses the duration configured in Admin when it starts. The default is 60 seconds.
- Both teams compete simultaneously.
- Operators can add or subtract points for either team before starting the timer, while it is running or paused, and after it reaches zero, including after submission.
- The timer reaching zero finishes the match. The team with the higher recorded score wins. Equal scores are a tie. Score corrections after the timer reaches zero recalculate the result.
- Scores must never be negative.

## 3. Technical Requirements

Build the application using:

- **Frontend:** React
- **Language:** TypeScript
- **Build Tool:** Vite
- **Styling:** Use a consistent, modern, responsive design with Helvetica Neue and a central colour palette in `src/theme.css`.
- **Data Persistence:** Local JSON file on the host server.
- **State Management:** React Context or another lightweight shared state solution.
- **Device Synchronization:** HTTP actions and server-sent events.

### 3.1 Architecture

The application should be a single-page React application with four distinct routes:

- `/display`
- `/display-timer`
- `/scoring`
- `/admin`

Each route must be independently accessible and capable of running in its own browser tab or window.

All routes must use the same underlying application data.

Use a central state management solution so that changes made on one page are immediately reflected on the other pages.

### 3.2 Local Data Storage

The host server uses `data/lan-state.json` to persist:

- Current match information.
- Optional team names and leaderboard inclusion for completed performances.
- Completed match history.
- Leaderboard settings and exclusions.
- Point values for both scoring actions.
- Timer duration for the match clock and team timers.
- Any other application settings.

Data must persist across browser refreshes and server restarts. On first use, import existing saved data when the original scoring browser opens the tracker before any new changes are made.

The application must not require an internet connection to function.

The application should include sensible error handling for missing or invalid stored data.

## 4. Synchronization Across Devices

This is a core requirement of the application.

The display, Scoring, and Admin pages can be open simultaneously on separate devices or in different tabs on the same device.

For example:

- One browser window displays the live scoreboard on a television or projector.
- Another browser window is used by the match operator to control scoring.
- A third browser tab is used to access the Admin Page.

All instances must remain synchronized.

### 4.1 Synchronization Requirements

Whenever data changes on a device, all open instances of the application must receive the update automatically.

This includes:

- Red Team score changes.
- Blue Team score changes.
- Point value changes.
- Appearance changes.
- Changes to names on completed performances.
- Timer updates.
- Timer duration changes.
- Timer start, pause, and resume actions.
- Match status changes.
- Match submissions.
- Adding a named performance to the leaderboard.
- Starting a new match.
- Resetting a match.
- Editing historical matches.
- Deleting historical matches.
- Clearing the leaderboard.
- Restoring an individual match to the leaderboard.

Users should not need to refresh a page to see changes.

### 4.2 Shared Actions

All connected devices can submit the same match, scoring, and admin actions over HTTP. The server validates each action against the current state and saves the resulting state.

### 4.3 Live Updates

The server sends the latest state to newly opened or reconnected pages and streams updates to all connected pages using server-sent events. Each page updates its React state through the same client store.

### 4.4 Avoiding Conflicting Updates

The application should be designed to avoid inconsistent data if two devices attempt to modify the application at approximately the same time.

Requirements:

- Every state update should have a unique update ID.
- Every update should include a timestamp.
- Updates should include a version number or revision counter.
- Each instance should ignore updates it has already processed.
- The application should have a clear strategy for resolving conflicting updates.
- Match submissions must be protected against duplicate execution.

The server applies and saves one action at a time. Each score update identifies the match, team, scoring action, and unique request ID. The server applies the configured point value in effect when saving the update.

The application should never silently overwrite a newer state with an older one.

### 4.5 Timer Synchronization

The timer requires special consideration because multiple tabs may be open simultaneously.

The server owns the authoritative state for the match timer and both team timers.

Do not allow every tab to independently decrement and save the timer every second.

Instead:

- Store the timer's status.
- Store the time remaining when paused.
- Store the timestamp when the timer was started or resumed.
- Calculate the remaining time using the current time and the stored start timestamp.
- Broadcast timer state changes when the timer starts, pauses, resumes, resets, or finishes.
- Each page should calculate and display the remaining time locally using the same authoritative timer state.

This prevents the timer from running faster when multiple tabs are open.

When the timer reaches zero, the server performs the match-finished transition and sends the resulting state to connected pages.

The timer must continue to behave correctly if the browser tab is temporarily inactive or throttled.

### 4.6 Connection and Synchronization Status

Display a small synchronization indicator on the Scoring and Admin Pages.

Possible states:

- Synced
- Synchronizing
- Sync Error

The Display Page should not need to show this indicator prominently.

If synchronization fails, the application should communicate the problem to the operator rather than silently allowing different pages to display inconsistent information.

### 4.7 Opening Multiple Pages

Users should be able to open each page independently.

For example:

- Open `/display` in one window.
- Open `/display-timer` on a spectator screen for the team countdowns.
- Open `/scoring` in another window.
- Open `/admin` in another tab.

Each page should load the latest persisted application state when opened.

Opening a new tab must not create a new match or reset existing data.

Navigating between routes must not reset the current match.


## 5. Application Pages

### 5.1 Display Page

The Display Page is designed to be shown on a large screen or monitor for spectators.

It should use a split-screen layout with two main sections.

The spectator layout starts with the scoreboard and leaderboard. Omit the navigation bar, page title, and timer status label.

#### A. Live Match Display

Display:

- Red Team and Blue Team labels.
- Red Team current score.
- Blue Team current score.
- Match timer sized to match the team scores, with unpadded minutes, for example `2:00` or `0:09`.

The scores and timer must update immediately whenever they are changed on the Scoring Page.

The display should be visually clear and readable from a distance.

#### B. Leaderboard

Display a leaderboard of the highest-scoring individual team performances that were explicitly added after a match and are eligible after any leaderboard clear.

Show today’s highest leaderboard score and its team name in a box above the leaderboard. Use the local day and the same ranking and eligibility rules as the daily leaderboard. Keep the box visible while the leaderboard rotates between views.

Each leaderboard entry should show:

- Position/rank.
- Team name.
- Score achieved.

The leaderboard should automatically update when:

- A named performance is added.
- A published score is corrected on the Scoring Page.
- An existing match is edited.
- A match is deleted.
- The leaderboard is cleared.
- An individual match is restored to the leaderboard.

Leaderboard sorting rules:

1. Sort by individual team score, highest to lowest.
2. If two entries have the same score, use the most recent match as the tiebreaker.
3. Each team's added performance should be ranked separately, regardless of whether that team won or lost its match.

For example:

| Rank | Team | Colour | Score |
|---|---|---|---:|
| 1 | Team Alpha | Red | 75 |
| 2 | Team Bravo | Blue | 65 |
| 3 | Team Charlie | Red | 60 |
| 4 | Team Delta | Blue | 45 |

A team should be able to appear multiple times on the leaderboard if it achieves multiple high scores in different matches.

The leaderboard should display a configurable number of top entries, with a default of 10.

### 5.2 Display Timer Page

Use the Display Page layout with the Red and Blue countdowns in place of the live scores. The logos occupy the header. Keep both countdowns visible in every layout. Use the split layout when the regular Display Page is set to leaderboard only.

### 5.3 Scoring Page

The Scoring Page is the main interface used by match operators.

It should contain a clear scoring interface for both teams.

#### A. Team Scoring

Provide two distinct sections.

**Red Team**

- Current score.
- Button to add the configured points for scoring a ball.
- Button to add the configured points for tipping the hive.
- **Descore ball** and **Descore tip** buttons below the scoring buttons.

**Blue Team**

- Current score.
- Button to add the configured points for scoring a ball.
- Button to add the configured points for tipping the hive.
- **Descore ball** and **Descore tip** buttons below the scoring buttons.

Each enabled button press should immediately update the relevant team's score. Disable a Descore button when its configured value is zero or exceeds the team's current score.

The interface should make it obvious which team each scoring control belongs to.

Scoring buttons remain available in every timer state. If the current match has already been submitted and its history record still exists, a score correction updates the live score and the existing history record together. Recalculate the result and refresh any published leaderboard entry. If the history record was deleted, scoring updates the live score without recreating the record.

#### B. Match Timer

Provide a timer that:

- Counts down from the duration saved in Admin when started.
- Can be started.
- Can be paused.
- Can be resumed.
- Can be reset to the configured duration.

The timer should count down in seconds.

When the timer reaches zero:

- Automatically stop the timer.
- Mark the match as Finished.
- Keep scoring controls available for corrections.
- Allow the operator to submit the match or reset it.

The timer should use accurate timestamp-based calculations rather than relying on the frequency of React rendering or interval callbacks.

Give each team a separate countdown with Start, Pause, Resume, and Reset controls in its scoring panel. Each control affects that team’s timer only. Reset Match and Start Next Match prepare all timers to use the configured duration. Match submission uses the match clock.

Provide optional match sounds controlled from the Scoring Page. An operator can enable sounds in one Scoring tab and hear a short confirmation beep. Play the bundled `ftc_match_start.mp3` when a match starts and `ftc_match_end.mp3` when it reaches zero. Let the operator mute sounds from that tab.

On a page with sounds enabled, play the same end horn when either team timer reaches zero. Play one horn when both finish together.

#### C. Match Controls

Provide the following controls:

- Start Match.
- Pause Match.
- Resume Match.
- Submit Match.
- Reset Match.
- Start Next Match.

These controls should have distinct purposes.

**Start Match**

- Starts the timer for a match that has not yet started.
- Changes the match status to In Progress.
- Preserves any points already entered.

**Pause Match**

- Pauses the countdown.
- Preserves the remaining time and current scores.

**Resume Match**

- Resumes the countdown from the remaining time.

**Submit Match**

The Submit Match button should:

1. Save the current match to persistent match history.
2. Record the date and time.
3. Save both team scores with blank team names.
4. Calculate the match result (Red win, Blue win, or Tie).
5. Mark the match as submitted and make the optional leaderboard entry controls available.

A match must not be submitted more than once.

Only allow submission when the match is Finished.

**Reset Match**

- Resets the match clock and both team timers to the configured duration.
- Resets both team scores to zero.
- Starts a fresh match attempt with a new match ID and blank team names.
- Returns the match status to Not Started.
- Does not create a match history entry.
- Does not delete any previously completed matches.

Ask for confirmation before resetting a match that has existing scores.

**Start Next Match**

- Only available after the current match has been submitted.
- Creates a new match.
- Resets both team scores to zero.
- Resets the match clock and both team timers to the configured duration.
- Returns the match status to Not Started.
- Starts with blank team names.
- Preserves all previously submitted matches and leaderboard data.

Reset Match and Start Next Match must be separate buttons with separate behaviours.

All actions must synchronize across open tabs and windows.

#### D. Post-Match Leaderboard Entries

After a match is submitted, give the operator a separate blank name field and an Add to Leaderboard button for each team. Allow the operator to add one team, both teams, or neither.

Adding a performance requires a nonblank name and uses that team's recorded score. Save the name and leaderboard inclusion on the completed match. Each team can have one leaderboard entry per match. Match history includes both scores even if the operator skips this step or adds only one performance.

If the submitted match is excluded by a leaderboard clear, direct the operator to restore that match in Admin before adding another entry. If the history record has been deleted, the post-match leaderboard entry controls are unavailable.

Reset Match and Start Next Match clear any unfinished name entry. The live scoreboard continues to identify teams by colour.

### 5.4 Admin Page

The Admin Page provides tools for managing match history and leaderboard data.

#### A. Match History

Display a table containing all completed matches.

Each entry should show:

- Match ID.
- Match date and time.
- Red Team name, when recorded.
- Red Team score.
- Blue Team name, when recorded.
- Blue Team score.
- Winner.
- Combined match score.

Allow administrators to:

- View match details.
- Edit the team names.
- Edit the scores of an existing match.
- Delete an individual match.
- Delete all saved matches and their leaderboard entries after confirming the match list.
- Export all submitted matches as a CSV with match IDs, timestamps, team names and scores, winner, and combined score.

Show dialogs over the visible page with a lightly dimmed backdrop.

When a match is edited or deleted, the leaderboard must automatically recalculate.

Editing a match should update its existing leaderboard entries. Entering a name in Admin keeps the existing leaderboard inclusion setting. If an administrator clears a published team's name, that entry is hidden until the team has a nonblank name again.

If an administrator edits scores on the currently displayed submitted match, update its live scores and result in the same transaction.

Deleting a match should remove its performances from the leaderboard.

Apply bulk deletion to the reviewed match list. If the list changes before confirmation commits, request a new confirmation for the updated list.

#### B. Leaderboard Management

Provide a button to clear the leaderboard.

Clearing the leaderboard should require confirmation.

**Important:** Clearing the leaderboard must NOT delete match history.

The leaderboard should be calculated from match history. Clearing the leaderboard should exclude all matches submitted up to that point and preserve their history and leaderboard inclusion settings.

Historical matches must remain accessible through the Admin Page.

After clearing, newly submitted matches are eligible for the leaderboard when the operator adds a named performance.

An older match remains excluded after edits. Provide a Restore to Leaderboard action on each excluded match in Admin. Restoring a match makes its previously added named performances eligible again and leaves other matches excluded.

Leaderboard clearing and individual restoration must synchronize across all open tabs and windows.

#### C. Scoring Settings

Provide a Points per action section where administrators can set and save the ball and hive values. The Scoring Page shows the saved values on its buttons and updates when changes arrive from another tab.

Align the two point fields and Save points button to the right within the settings panel.

Provide a Timer duration setting in seconds. Accept whole seconds from 1 through 3,600. Ready timers display the new duration after saving. Running and paused timers retain their original timing. Submitted matches record the duration in effect when the match clock started.

#### D. Appearance

Provide a theme selector with Dark, Dark (offbrand), Navy, Light, and Light (offbrand) options. Dark is the default and replaces the old Inverse light option. On Display, Dark uses black panels and white leaderboard names. On Scoring and Admin, Dark uses black panels, aqua controls, and teal secondary text. Navy uses teal panels, a navy base, and a navy spectator timer area. Light uses a white base. Both offbrand options use red `#E94B4B` in place of hot pink. Save the selection and apply it across all open tabs, loading older Inverse light preferences as Dark.


## 6. Data Model

The application should maintain the following core data structures.

### 6.1 Current Match

- Unique match ID.
- Red team score.
- Blue team score.
- Remaining time.
- Each team’s timer status and timing data.
- Match status.
- Match start timestamp.
- Submission status.

### 6.2 Completed Match

Each completed match should store:

- Unique match ID.
- Date and time.
- Optional Red Team name.
- Optional Blue Team name.
- Red team score.
- Blue team score.
- Match duration.
- Match result.
- Submission timestamp.
- Leaderboard inclusion for each team's performance.

### 6.3 Leaderboard

The leaderboard should be derived from named performances explicitly added from completed match history, subject to match-level exclusions and restorations.

Each team performance should be represented as an individual leaderboard entry containing:

- Match ID.
- Team colour.
- Team name.
- Score.

Maintain any additional metadata needed to support clearing and restoring the leaderboard without deleting historical matches.

### 6.4 Application State

Maintain a central application state containing:

- Current match.
- Completed match history.
- Leaderboard configuration.
- Leaderboard exclusions.
- Application settings.
- Scoring action point values.
- State revision/version.
- Last update timestamp.

The application state must be persisted and synchronized across all open instances.

## 7. User Interface and Design

The application should have a clean, modern, and functional design.

Design requirements:

- Use the event palette with the selected theme's colours. Give the Red and Blue score boxes thick team-colour outlines on the Display and Scoring Pages.
- Fill the two add-point buttons with their team's colour on the Scoring Page.
- Show the supplied FIRST Tech Challenge UK & Ireland and More Than Robots marks. Use black variants on white surfaces and white variants on dark surfaces.
- Size both event logos to 80% of the spectator timer’s height, preserving their proportions when space is tight.
- Use large, highly visible score displays.
- Use wider digit spacing on scores and countdown timers.
- Make scoring buttons easy to identify and operate quickly.
- Use a large, prominent countdown timer.
- Ensure the Display Page is optimized for large screens.
- Ensure the Scoring and Admin Pages work on desktop and tablet screens.
- Use consistent typography, spacing, colours, and components across all pages.
- Provide navigation on the Scoring and Admin Pages. Keep the Display Page focused on the spectator view.

Avoid unnecessary animations or visual effects that could distract from live scoring.

## 8. Reliability and Edge Cases

The application must handle the following situations:

- Refreshing the browser must not erase completed matches.
- Navigating between pages must not reset the current match.
- Opening a new tab must load the latest application state.
- Changes in one tab must appear in all other tabs.
- Simultaneous updates must not silently overwrite newer data.
- Scores must never become negative.
- A completed match must not be submitted multiple times.
- The leaderboard must remain correctly sorted after edits or deletions.
- Resetting a match must not accidentally delete previously completed matches.
- Starting a new match must not overwrite the previous match.
- The timer must not accidentally run faster or slower due to UI updates or multiple open tabs.
- The timer must continue to calculate correctly when a browser tab is inactive.
- The timer must not continue running after reaching zero.
- The application must handle ties correctly.
- Post-match names must be preserved on the completed match. Every new or reset match starts with blank names.
- Score corrections on the current submitted match must update any existing history record and its published performances without duplicating the submission.
- Clearing the leaderboard must not delete match history.
- Clearing the leaderboard must not cause old matches to reappear unexpectedly.
- Restoring one match must leave all other excluded matches excluded.
- The application must create state when the server data file is missing and report an error if the file is corrupted.
- Synchronization failures must be communicated clearly to the operator.

## 9. Acceptance Criteria

The application is considered complete when all of the following work:

1. Team names stay blank during a match. After submission, users can enter a name and add the recorded score for either team to the leaderboard.
2. New and reset matches start with both teams at zero points. Starting the timer preserves points entered before it starts.
3. Users can apply the configured ball value to either team, with a default of 1 point.
4. Users can apply the configured hive value to either team, with a default of 20 points.
5. Timers count down from the duration saved in Admin when started, with a default of 60 seconds.
6. The timer can be paused and resumed.
7. The timer automatically finishes the match at zero.
8. Scoring is available before start, during play, while paused, after the timer finishes, and after submission. Post-submission scoring updates any existing history record and its published leaderboard entries.
9. The Display Page reflects score and timer changes immediately.
10. Completed matches can be submitted and saved with both scores and blank names. Either, both, or neither performance can be added to the leaderboard afterward.
11. Matches cannot be submitted twice.
12. Completed matches appear in match history.
13. The leaderboard ranks individual team performances correctly.
14. A team can appear multiple times on the leaderboard.
15. Administrators can edit historical match scores and team names.
16. Administrators can delete individual matches.
17. The leaderboard updates after historical match changes.
18. Administrators can clear the leaderboard without deleting match history.
19. After clearing the leaderboard, users can add named performances from newly submitted matches and restore older matches individually.
20. Reset Match and Start Next Match work independently.
21. Data persists across browser refreshes and server restarts.
22. The application works entirely offline after installation/build.
23. All four pages can run simultaneously in separate browser tabs or windows.
24. Changes made in one tab are reflected in all other tabs without refreshing.
25. The timer remains synchronized across all open tabs.
26. Simultaneous updates do not result in lost scores or inconsistent match history.
27. Duplicate match submissions are prevented across tabs.
28. All open tabs recover the latest state after being refreshed.
29. Admin point settings persist after refresh and update the scoring buttons across tabs.
30. Admin exports all submitted results as a CSV, including scores from cleared or unpublished leaderboard entries.
31. The Display Page shows a timer such as `2:00` with the scores and leaderboard and omits navigation, a page heading, and the timer status label.
32. The Admin theme selector updates all pages and restores the chosen theme after refresh.
33. Operators can subtract the configured ball or hive value from either team. Concurrent corrections preserve nonnegative scores, and corrections to submitted results update history and any published leaderboard entries.
34. Administrators can delete all saved matches in one confirmed action, and all open tabs update the history and leaderboard.
35. An enabled page plays a single start cue and a single finish cue, including for matches started on another device. Timer resumes, resets, submissions, and page loads do not replay either cue.
36. Any device that can open the tracker can start or control a match, score, and use Admin. The timer continues if all browsers close.
37. Red and Blue timers can start at different times from Scoring and count down independently on Display Timer. Each timer reaches zero even if the match clock is idle.

## 10. Implementation Instructions

Build the application as a complete, working product rather than a static UI mockup.

### 10.1 Planning

Before implementing:

1. Review the requirements.
2. Establish the application architecture and data model.
3. Plan the shared state management approach.
4. Plan local server persistence.
5. Plan synchronization across devices.
6. Define a strategy for handling conflicting updates.
7. Plan timer synchronization.
8. Plan the reusable components and page structure.

### 10.2 Implementation

Implement the application using the agreed technical stack.

Prioritize correctness and reliability of:

- Scoring.
- Match management.
- Timer functionality.
- Synchronization across devices.
- Data persistence.

Do not leave placeholder buttons or non-functional controls.

Keep the application architecture modular, with reusable components and clearly separated responsibilities for:

- UI components.
- Application state.
- Data persistence.
- Communication between the server and connected devices.
- Match and scoring logic.
- Timer logic.
- Leaderboard calculations.

### 10.3 Testing

Test the complete match lifecycle, including:

- Confirming team names start blank and the live scoreboard uses colour labels.
- Opening all four pages across separate tabs and devices.
- Starting a match from another device.
- Scoring points before start, during play, while paused, after the timer finishes, and after submission.
- Changing the ball and hive values and scoring with them in a separate tab.
- Confirming live synchronization.
- Pausing and resuming.
- Finishing a match.
- Submitting a match with blank names and adding either, both, or neither performance to the leaderboard afterward.
- Starting the next match.
- Resetting a match.
- Editing historical matches.
- Deleting individual historical matches and confirming bulk deletion.
- Exporting match history to CSV.
- Clearing the leaderboard and restoring individual matches.
- Refreshing individual tabs.
- Closing and reopening the browser.
- Testing simultaneous updates from different tabs, including scoring while another tab submits the match or adds a leaderboard entry.

### 10.4 Final Requirements

The finished application should be fully functional and ready to use.

Ensure that:

- All four pages work independently.
- All pages synchronize automatically.
- Match history persists.
- The leaderboard calculates correctly.
- The timer remains accurate.
- All controls perform their intended actions.
- The application works offline.
- There are no obvious errors or unfinished features.

Where a requirement is ambiguous, make a sensible implementation decision and document it rather than silently ignoring it.

Do not stop after creating the visual interface. Complete the underlying functionality and test the application before considering the project finished.

