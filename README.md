# Life Todo — setup guide

An installable iPhone web app (PWA) for errands, shopping, household chores, daily habits, finances,
and a proactive "What can I knock out?" tab.

## Services (both free)

| Need | Service | Why |
|---|---|---|
| Hosting | **GitHub Pages** (or Netlify / Cloudflare Pages) | Free HTTPS, which iOS needs to install a web app. Updating = replacing files. |
| Database + login | **Supabase** (free tier) | Postgres database + email/password login. Keeps your tasks safe in the cloud and synced between devices. |

## 1. Host the app (GitHub Pages, ~5 min)
1. Create a GitHub account → **New repository** → name it `lifetodo` → **Private** is fine on paid plans; on free plans use Public (no task data lives in the repo, only code).
2. **Add file → Upload files** → drag in every file from this folder → Commit.
3. **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main` / root → Save.
4. After ~1 min your app is at `https://<username>.github.io/lifetodo/`.

## 2. Install on iPhone
Open that URL in **Safari** → Share button → **Add to Home Screen**. It now opens full-screen like a native app and works offline.

## 3. Turn on cloud sync (Supabase, ~5 min) — strongly recommended
1. Sign up at supabase.com → **New project** (any name/region, save the DB password).
2. **SQL Editor → New query** → paste the contents of `supabase.sql` → **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key**.
4. Either paste them into `config.js` (then re-upload it), or enter them in the app under ⚙︎ Settings.
5. In the app: ⚙︎ → **Create account** with your email + password → confirm via the email → **Sign in**.
   (Optional: Supabase → Authentication → Sign In / Providers → Email → turn off "Confirm email" to skip that step.)

The dot next to ⚙︎ shows sync status: grey = local only, green = synced, orange = signed out, red = error.

## How your data survives app updates
- App **code** (these files) and your **tasks** are stored separately. Updates only replace code.
- Tasks are saved on the device (localStorage) *and* in Supabase. Any edit syncs within a second.
- Each task has a schema version; new versions of the app upgrade old tasks in place (`migrateItem` in `app.js`) rather than discarding them.
- ⚙︎ → **Export backup** gives you a JSON file anytime. Import merges, never wipes.

> iOS note: an app added to the Home Screen has its own storage, separate from Safari tabs.
> Without Supabase, tasks live only in that one installed app. Turn on sync to be safe.

## Shipping an update
Replace the changed files in the GitHub repo (or `git push`). Bump `CACHE` in `sw.js` and `APP_VERSION` in `app.js`, and add an entry (plus screenshots in `whatsnew/`) to `changelog.js`.
Open the app on your phone; it picks up the new version (close and reopen it if you still see the old one).

## Using the app
- **First run:** new visitors who aren't signed in see demo tasks in every list plus a banner to connect an account and add a name. Demo tasks never sync and are removed on sign-in (or tap *Clear demo tasks*); editing one turns it into a real task.
- **Signed out = generic:** signing out (or opening the app without a session) sets your own tasks and name aside on the device and shows only demo tasks. Signing in restores them and uploads anything that hadn't synced.
- **+** (above the bottom bar on phones and tablets; below the floating Home · Pinned · Activity bar on a computer) opens the add pop-up: type the item, then use the **Category**, **Priority** and **Schedule** buttons (each shows its current value and opens a small menu: date, time and repeat live under Schedule). *More options* holds store, quantity, amount, where and notes. Editing a task uses the same pop-up.
- **☰** opens the side menu with your categories (General, Errands, Shopping, Household, Daily, Gym, Finance, Desk, plus any you add; hidden ones don't show). On a computer (900px+) it stays open as a sidebar; your tasks are centred and Home · Pinned · Activity, the + and your avatar sit on the right edge (v1.28). On tablets and wider, pop-ups open as a centered panel.
- **★ Favorites** (called Pinned before v1.40) shows your favorite categories, lists and tasks. Tap ☆ on a task, next to a list's name, or next to a category's name to add it. The pencil reorders them (v1.31).
- **Priority:** None (no highlight), Low (blue), Medium (orange), High (red).
- **Shopping:** the top is your shopping **to-dos** (grouped by store); the bottom is **lists** — named collections (e.g. “Costco run”, “Weekend groceries”) that reference those same to-dos and show a progress bar. An item can be in several lists; checking it off anywhere checks it everywhere. Refunds/returns are highlighted purple. **Share a list** (private by default): open it → *Share this list* → tick a saved collaborator or invite by email. Each list is shared on its own. Shared items show who added them and can be **assigned** to a member (open the item → Assign to). People you've already shared with appear as one-tap options.
- **Forgot password:** Settings → *Forgot password?* sends a reset email. Tap its link (opens the app and asks for a new password) or type the code from the email into the app.
- **No surprise deadlines:** tasks only get a due date, time or repeat schedule if you type or pick one.
- **Smart entry:** type naturally and the add pop-up fills in the details (shown as blue chips under the text field and on the Category / Priority / Schedule buttons; anything you change by hand wins):
  - *List:* "pay rent" → Finance, "vacuum" / "set up lock at home" / "fix faucet" / anything "at home", "around the house" or in a room → Household, "email landlord" → Desk, "call dentist" → Errands (📱), "milk" / "buy …" → Shopping, "… every day" → Daily, Muay Thai / climbing / yoga / Muok → Gym, anything unmatched (added from Now) → General, or say "#desk" / "to my errands list".
  - *Store & refund:* "refund box on Amazon" → Shopping · Amazon · Refund; "toothbrush at grocery store" → Groceries; "paper towels" → Costco / Bulk. Knows ~40 common stores plus any you've added.
  - *When:* today, tonight, tomorrow, Monday / next Friday, this weekend, end of week/month, in 2 weeks, Dec 12, 4/15, the 1st; times like 3p, 3:30pm, noon, morning.
  - *Repeats:* every week / month / Monday / 3 days, biweekly, quarterly. *Priority:* urgent / asap / important / "!" → High, "low priority" / someday → Low. *Amount:* "$120". *Qty:* "2 milk", "eggs x2".
  - The saved name drops the parsed bits ("buy toothbrush at grocery store" → "Toothbrush").
- **Repeating tasks (v1.25, v1.30):** pick a repeat with the chips in the Schedule menu (Never · Daily · Weekly · Every 2 weeks · Monthly). *More…* opens a wheel for every 1–30 days / weeks / months / years; weekly repeats can land on a chosen weekday and monthly ones on a date or an nth weekday ("on the first Saturday"). Shopping items can repeat too ("milk every week"). When you check one off it rests until its next cycle — on its due date by default; Finance bills come back at the start of their due week (weekly) or due month (monthly or longer). The **Scheduled** page in the side menu has **Current** (repeating tasks out now — check them off, or untick the same day to undo) and **Upcoming** (waiting for their next cycle; **Skip** skips the next cycle, ↺ brings it back) (v1.28). Deleting one asks whether to **Skip this one** or **Delete all future**.
- **Notify me (v1.25):** in the Schedule menu, choose how many days early a task should show up. From then until it's due it sits in **🔔 Coming up** on Home, and your first reminder that day mentions it.
- **Lists in every category (v1.27, v1.40):** every category except Daily has lists (e.g. "Japan trip", "Our home", "Push day"). They show as cards with a progress ring, who created the list and the faces of the people it's shared with. With more than 4 lists, an "Other lists" stack opens a page listing them all. Tap 📌 to pin a list to the top of its category; the rest are sorted by when you last opened or changed them, then by the last change anyone made (pins and recent use are synced in prefs `listTacks` / `listUsed`). On a list's page, ⋯ opens **List settings** (name, stores, people, invites, leave / delete). Adding or editing a task can put it in one list (the **List** row); in a shared list, tap a face under **Assign to** to assign it (tap again for anyone).
- **Archived lists (v1.41):** a list whose items are all checked off moves to **Archived** (a row under a category's lists) → *Completed*; unchecking an item brings it back. Finishing a list earns a 20-point bonus split by how many of its items each person checked off (it counts toward that category's ring and disappears if the list is reopened), and everyone else on a shared list gets a notification and push (`list_done`, from the `li_list_done` trigger). Leaving a list someone else created archives a read-only copy under *Shared* (a `_list` record with `archived: 'left'` and a `snapshot`); its tasks leave your lists unless they're also in one of your own lists. The copy's ⋯ menu can **Ask to rejoin** (`request_rejoin` RPC, once a day; the creator gets a notification with **Share**, allowed by the `list_left` table), **Clone** or **Delete copy**.
- **Press and hold a list (v1.41)** anywhere (cards, rows, Favorites, Archived) for **Edit · Clone · Leave** (Leave only on lists someone else created, with a confirmation). **Clone** copies name, notes, quantity, priority, amount, where, list and repeats, all unchecked, and can share the copy with the same people.
- **Shopping lists (v1.41):** six default lists — Online, Groceries, Costco, Hardware store, Gear, Furniture — replace store groups and "In the cart" (an item's `store` names its default list; old stores were mapped over in data schema v4). They show as cards only while they have something in them. Smart entry picks the list from the words (`parse.js`, `shopListFor`). Refund is a switch under the List row.
- **Line icons and Today (v1.42):** the start page is **Today** (sunrise icon). Categories, rings and default shopping lists use line icons stored as `'i:<key>'` (`ICONS` in `app.js`, drawn by `svgIc`/`icHTML`); anything else in `icon` is shown as an emoji. The category editor offers 35 icons (`ICON_LIB`) plus **Use an emoji instead…**; saved emoji ring icons are mapped to line icons when read (`RING_EMOJI_IC`). Place chips keep their emoji. Since v1.43 Errands is a dashing runner (also its ring) and the Lifestyle ring a heart; saved 🌱 / 🚗 ring icons map to those.
- **All items (v1.40):** a category's loose tasks ("To-dos" before) show 5 at a time with *Show all*; add with the floating +. A shared list from a category you don't have (someone else's own category) shows under General.
- **Categories (v1.27):** Settings → *Categories* turns categories off (their tasks, lists, ring and reminders disappear until you turn them back on; hiding one also leaves the lists in it that others share with you), reorders them, and adds your own with an emoji (or up to 2 custom emoji via *Select custom…*), name, ring colour, weekly goal and the places you can do it. Built-in categories can't be renamed. Deleting your own category hides its tasks for good.
- **What's new (v1.25):** after an update the app shows what changed since the version you last opened; *Learn more* (or Settings → What's new) lists recent versions with screenshots. Release notes live in `changelog.js` and `whatsnew/`.
- **Rings (v1.31):** Activity tracks 4 rings by life area — Home (Household, General), Lifestyle (Gym, Daily), Money & admin (Finance, Desk), Errands (Errands, Shopping); each adds up its categories' points. *Edit rings* renames them, sets goals, moves categories and picks unique colours; your own categories choose a ring in Settings → Categories.
- **Category rings (v1.26, v1.27, now grouped):** Activity shows a ring per category for the Day, Week or Month — Done, On track or Behind (days are never behind; closing a day ring earns +5 bonus pts), with a streak for each. A category with nothing to do shows a full "All clear" ring (no points, but its streak continues; v1.30). Tap a ring for that category's page with its week, month, streak and open tasks. Set weekly goals and pick which rings to show under *Edit goals*; Home shows this week's rings and the category you're behind on.
- **Account & avatar (v1.26):** Settings → Account holds your profile and sync. Tap ✎ to rename; tap your avatar to choose initials, colour and pattern or add a photo (stored in the Supabase `avatars` bucket).
- **Pull down** at the top of any page to sync with the cloud and check for an app update.
- **Sharing (v1.27):** sharing happens through lists only — Household is no longer shared as a whole (an existing shared Household became the shared list "Our home"). Shared items show who added them ("by Lara") and who they're assigned to. Points go to whoever checks a shared item off; missed-deadline penalties only hit the assignee. Leaving a list keeps a private copy.
- **Swipe left** on a row for a red pill that grows out of the edge as you drag (v1.31, v1.36): tap it, or swipe all the way, to delete (Undo appears briefly). On Pinned it unpins instead. Since v1.32 this also works while editing the order on Pinned (drag the ≡ handle to reorder); a swipe only acts straight away past 55% of the row and at least 200px, and the open pill ignores scrolls under 10px.
- **Swipe gestures (v1.30, phones and tablets):** swipe right from the left edge to open the side menu (swipe left to close it); swipe right anywhere else to go back.
- **Home** (v1.27): greets you by name, then shows where you are (tap the pill: Anywhere · Home · At my desk · Out & about · Gym · Store — tasks you can do there move to the top, the greeting changes (the sheet says "Choose a location to get relevant task recommendations"), and after an hour it asks "Still at the gym?"), this week's rings (tap for Activity), **Due** (a light blue card: older tasks say "From Mon", plus due today or tomorrow morning; v1.34), **Recommended** (top tasks with reasons — assigned to you weighs most; *Not now* hides one until tomorrow) and **Catch up** (up to 3 categories behind on this week's goal). Home never mentions losing points.
- **Activity** (bottom bar): each day's net score = points earned (10 per task, +5/+10/+15 for low/medium/high priority, 3 per shopping item) (since v1.34 missed deadlines don't take points away). Days are rated and color-coded on a 5-week calendar; hit your daily goal for a productive day and build a streak.
- **Notifications (v1.34, v1.38):** the bell left of your avatar opens Notifications, with scrolling buttons **All · Tasks · Activity · Updates**. Tasks covers tasks due today, Notify me tasks and changes people make in your shared lists (added, assigned, priority, due date, checked off, removed); Activity covers ring progress; Updates covers new app versions. Notifications are grouped Today / Earlier. A blue dot on the bell means something arrived since you last opened the page (synced across devices). Swipe left to **Clear** one, or **Clear all** (both with Undo). Your phone also gets a push when someone shares a new task with you or assigns you one. Shared rows come from the `notifications` table, written by database triggers on `list_items` (see `supabase.sql`).
- **Priority flags (v1.39):** a task's priority shows as a small pennant in its colour (red high, orange medium, blue low), with an accessible label.
- **Do Not Disturb (v1.34, v1.38):** Settings → Do Not Disturb (right under Account). The switch by the title shows whether it's on right now. **Productive hours** (on by default, 9 AM–9 PM) turns it on outside your hours and off inside them, either **Every day** or **Each day** with its own times (a day switched off is a rest day: Do Not Disturb all day; times may run past midnight). Flipping the switch yourself lasts until the next start or end of your productive hours. While it's on there are no reminders or pushes, and Home shows what you've done instead of recommendations; tap that card to jump to the Do Not Disturb settings (v1.39). Saved in the synced prefs record (`quiet`), which the `send-reminders` function also reads.
- **Reminders** (Settings): push notifications at chosen times when tasks are due today, coming up, or high priority (not while Do Not Disturb is on). iPhone needs iOS 16.4+ and the app opened from the Home Screen. Powered by the `send-reminders` Supabase Edge Function + an hourly pg_cron job (see `supabase.sql`).
- Recurring chores and bills roll forward to the next due date when checked off. Daily habits reset each day and track a streak.
