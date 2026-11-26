# FTC Score Tracker

## 1. Project Overview

FTC Score Tracker is a local web application for tracking scores during a simple two-team robotics game.

The application allows users to:
- Record points for either team at any time.
- Display live match information.
- Maintain a leaderboard of the highest-scoring teams.
- Optionally name and add individual team scores to the leaderboard after a match.
- View and manage historical match results.

The application will have three main pages:

1. **Display Page** – Shows the current match, live scores, timer, and leaderboard.
2. **Scoring Page** – Allows users to control the match timer, update scores, submit matches, and optionally add named scores to the leaderboard after a match.
3. **Admin Page** – Allows administrators to view, edit, and manage match history and leaderboard data.

Each page should be accessible through its own URL route and should be capable of running in a separate browser tab or window.

All three pages must share the same application data and synchronize changes in real time.

The application will run entirely locally on a single laptop. It does not require a remote database, cloud service, or internet connection.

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

- Each match lasts exactly 2 minutes (120 seconds).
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
- **Data Persistence:** Browser localStorage.
- **State Management:** React Context or another lightweight shared state solution.
- **Cross-Tab Communication:** Browser BroadcastChannel API.

### 3.1 Architecture

The application should be a single-page React application with three distinct routes:

- `/display`
- `/scoring`
- `/admin`

Each route must be independently accessible and capable of running in its own browser tab or window.

All three routes must use the same underlying application data.

Use a central state management solution so that changes made on one page are immediately reflected on the other pages.

### 3.2 Local Data Storage

Because the application will run on a single laptop, all data should be stored locally.

Use localStorage to persist:

- Current match information.
- Optional team names and leaderboard inclusion for completed performances.
- Completed match history.
- Leaderboard settings and exclusions.
- Point values for both scoring actions.
- Any other application settings.

Data must persist when the browser is refreshed or closed and reopened.

The application must not require an internet connection to function.

The application should include sensible error handling for missing or invalid stored data.

## 4. Cross-Tab and Cross-Window Synchronization

This is a core requirement of the application.

The Display Page, Scoring Page, and Admin Page will often be open simultaneously in separate browser tabs or windows on the same laptop.

For example:

- One browser window displays the live scoreboard on a television or projector.
- Another browser window is used by the match operator to control scoring.
- A third browser tab is used to access the Admin Page.

All three instances must remain synchronized.

### 4.1 Synchronization Requirements

Whenever data changes in one tab or window, all other open instances of the application must receive the update automatically.

This includes:

- Red Team score changes.
- Blue Team score changes.
- Point value changes.
- Appearance changes.
- Changes to names on completed performances.
- Timer updates.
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

### 4.2 BroadcastChannel API

Use the browser's BroadcastChannel API to communicate between open application instances.

Create a shared communication channel, for example:

`ftc-score-tracker`

Whenever an application instance makes a state-changing action:

1. Update its local application state.
2. Persist the updated data to localStorage.
3. Broadcast a message containing the updated data or a description of the state change.
4. Other open application instances receive the message.
5. Those instances update their local state.
6. React automatically re-renders the relevant UI.

The BroadcastChannel implementation should be contained in a reusable service or shared state management layer rather than implemented separately on each page.

### 4.3 LocalStorage Synchronization

Use localStorage as the persistent source of application data.

Also listen for the browser's `storage` event as a fallback synchronization mechanism.

Important implementation details:

- The `storage` event does not fire in the same browser tab that made the change.
- BroadcastChannel should handle communication between the open application instances.
- Each instance should update its own React state when it receives a valid update.
- Avoid broadcasting messages in response to received messages, as this can create infinite update loops.

### 4.4 Avoiding Conflicting Updates

The application should be designed to avoid inconsistent data if two tabs attempt to modify the application at approximately the same time.

Requirements:

- Every state update should have a unique update ID.
- Every update should include a timestamp.
- Updates should include a version number or revision counter.
- Each instance should ignore updates it has already processed.
- The application should have a clear strategy for resolving conflicting updates.
- Match submissions must be protected against duplicate execution.

Prefer broadcasting state-changing actions rather than allowing every tab to independently overwrite the entire application state.

For example, a score update should identify the team, scoring action, and unique action ID. Apply the latest configured point value when saving the update.

Where practical, use the Web Locks API to coordinate critical operations such as submitting matches or modifying persistent data.

The application should never silently overwrite a newer state with an older one.

### 4.5 Timer Synchronization

The timer requires special consideration because multiple tabs may be open simultaneously.

The timer must have one authoritative state shared by all application instances.

Do not allow every tab to independently decrement and save the timer every second.

Instead:

- Store the timer's status.
- Store the time remaining when paused.
- Store the timestamp when the timer was started or resumed.
- Calculate the remaining time using the current time and the stored start timestamp.
- Broadcast timer state changes when the timer starts, pauses, resumes, resets, or finishes.
- Each page should calculate and display the remaining time locally using the same authoritative timer state.

This prevents the timer from running faster when multiple tabs are open.

When the timer reaches zero, only one application instance should perform the match-finished transition and broadcast the resulting state.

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
- Match timer with unpadded minutes, for example `2:00` or `0:09`.
- An indication of which team is currently winning, or whether the match is tied.

The scores and timer must update immediately whenever they are changed on the Scoring Page.

The display should be visually clear and readable from a distance.

#### B. Leaderboard

Display a leaderboard of the highest-scoring individual team performances that were explicitly added after a match and are eligible after any leaderboard clear.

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

### 5.2 Scoring Page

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

- Starts at 120 seconds.
- Can be started.
- Can be paused.
- Can be resumed.
- Can be reset to 120 seconds.

The timer should count down in seconds.

When the timer reaches zero:

- Automatically stop the timer.
- Mark the match as Finished.
- Keep scoring controls available for corrections.
- Allow the operator to submit the match or reset it.

The timer should use accurate timestamp-based calculations rather than relying on the frequency of React rendering or interval callbacks.

Provide optional match sounds controlled from the Scoring Page. An operator can enable sounds in one Scoring tab and hear a short confirmation beep. Play the bundled `ftc_match_start.mp3` when a match starts and `ftc_match_end.mp3` when it reaches zero. Let the operator mute sounds from that tab.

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

- Resets the current match timer to 120 seconds.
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
- Resets the timer to 120 seconds.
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

### 5.3 Admin Page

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

#### D. Appearance

Provide a theme selector with Dark, Dark (offbrand), Navy, Light, and Light (offbrand) options. Dark is the default and replaces the old Inverse light option. On Display, Dark uses black panels and white leaderboard names. On Scoring and Admin, Dark uses black panels, aqua controls, and teal secondary text. Navy uses teal panels, a navy base, and a navy spectator timer area. Light uses a white base. Both offbrand options use red `#E94B4B` in place of hot pink. Save the selection and apply it across all open tabs, loading older Inverse light preferences as Dark.


## 6. Data Model

The application should maintain the following core data structures.

### 6.1 Current Match

- Unique match ID.
- Red team score.
- Blue team score.
- Remaining time.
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
- Give the More Than Robots logo a larger display size beside the spectator timer.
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
- The application must handle missing or corrupted localStorage data gracefully.
- Synchronization failures must be communicated clearly to the operator.

## 9. Acceptance Criteria

The application is considered complete when all of the following work:

1. Team names stay blank during a match. After submission, users can enter a name and add the recorded score for either team to the leaderboard.
2. New and reset matches start with both teams at zero points. Starting the timer preserves points entered before it starts.
3. Users can apply the configured ball value to either team, with a default of 1 point.
4. Users can apply the configured hive value to either team, with a default of 20 points.
5. The timer counts down from 120 seconds.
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
21. Data persists across browser refreshes and browser restarts.
22. The application works entirely offline after installation/build.
23. All three pages can run simultaneously in separate browser tabs or windows.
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
35. An enabled Scoring tab plays a single start cue and a single finish cue, even when timing comes from another tab. Timer resumes, resets, submissions, and page loads do not replay either cue.

## 10. Implementation Instructions

Build the application as a complete, working product rather than a static UI mockup.

### 10.1 Planning

Before implementing:

1. Review the requirements.
2. Establish the application architecture and data model.
3. Plan the shared state management approach.
4. Plan localStorage persistence.
5. Plan BroadcastChannel synchronization.
6. Define a strategy for handling conflicting updates.
7. Plan timer synchronization.
8. Plan the reusable components and page structure.

### 10.2 Implementation

Implement the application using the agreed technical stack.

Prioritize correctness and reliability of:

- Scoring.
- Match management.
- Timer functionality.
- Cross-tab synchronization.
- Data persistence.

Do not leave placeholder buttons or non-functional controls.

Keep the application architecture modular, with reusable components and clearly separated responsibilities for:

- UI components.
- Application state.
- Data persistence.
- Cross-tab communication.
- Match and scoring logic.
- Timer logic.
- Leaderboard calculations.

### 10.3 Testing

Test the complete match lifecycle, including:

- Confirming team names start blank and the live scoreboard uses colour labels.
- Opening all three pages in separate tabs.
- Starting a match.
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

- All three pages work independently.
- All pages synchronize automatically.
- Match history persists.
- The leaderboard calculates correctly.
- The timer remains accurate.
- All controls perform their intended actions.
- The application works offline.
- There are no obvious errors or unfinished features.

Where a requirement is ambiguous, make a sensible implementation decision and document it rather than silently ignoring it.

Do not stop after creating the visual interface. Complete the underlying functionality and test the application before considering the project finished.

