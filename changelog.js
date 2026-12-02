// Release notes shown in the app's "What's new" popup and page (newest first).
// Add an entry with every release: `highlights` feed the popup, `changes` the full page,
// `shots` are phone screenshots in whatsnew/ (compressed JPEG).
window.LIFETODO_CHANGELOG = [
  {
    version: '1.26.0',
    date: '2026-12-02',
    highlights: [
      'Rings for each category, by day, week and month',
      'See at a glance which category you\'re behind on',
      'One Account section — tap ✎ to rename',
      'Make your own avatar or add a photo',
    ],
    changes: [
      'Activity has a ring per category (like Apple Fitness), with Day / Week / Month views',
      'Each ring shows Done, On track or Behind, plus its own streak',
      'Set weekly goals per category and choose which rings to show (Activity → Edit goals)',
      'Home shows this week\'s rings and points out the category you\'re behind on',
      'Your daily score, goal, calendar and streak are still on Activity',
      'Settings: Account and Cloud sync are now one section; tap ✎ next to your name to change it',
      'Tap your avatar to pick initials, a colour and a pattern, or add a photo — people you share with see it too',
    ],
    shots: [
      { src: 'whatsnew/1.26.0-rings.jpg', caption: 'Category rings' },
      { src: 'whatsnew/1.26.0-home.jpg', caption: 'This week on Home' },
      { src: 'whatsnew/1.26.0-account.jpg', caption: 'Account' },
      { src: 'whatsnew/1.26.0-avatar.jpg', caption: 'Avatar editor' },
    ],
  },
  {
    version: '1.25.0',
    date: '2026-12-02',
    highlights: [
      'Lists in General, shareable with others',
      'Shopping items can repeat ("milk every week")',
      'New Scheduled page for repeating tasks',
      '"Notify me" shows tasks early in Coming up',
    ],
    changes: [
      'Lists in General — group to-dos into a list and share it, just like shopping lists',
      'General is now the first category, above Errands',
      'Shopping items can repeat; checking one off brings it back next time instead of putting it in the cart',
      'Checked-off repeating tasks rest until their next cycle (bills come back at the start of their week or month)',
      'New Scheduled page in the side menu lists every repeating task',
      '"Notify me" in the Schedule menu: the task shows in Coming up on Home (and in your reminder) that many days early',
      'Repeats are quick chips: Never, Daily, Weekly, Every 2 weeks, Monthly, More…',
      'Deleting a repeating task asks: skip this one, or delete all future',
      'Checking off a repeating task shows when it\'s next due',
      'Clearer icons on the Category button',
      'This "What\'s new" page',
    ],
    shots: [
      { src: 'whatsnew/1.25.0-general.jpg', caption: 'Lists in General' },
      { src: 'whatsnew/1.25.0-schedule.jpg', caption: 'Repeats and Notify me' },
      { src: 'whatsnew/1.25.0-home.jpg', caption: 'Coming up on Home' },
      { src: 'whatsnew/1.25.0-scheduled.jpg', caption: 'Scheduled page' },
    ],
  },
  {
    version: '1.24.0',
    date: '2026-12-02',
    highlights: [
      'Category, Priority and Schedule buttons when adding a task',
      'Floating Home · Pinned · Activity bar on computers',
    ],
    changes: [
      'Adding and editing use Category, Priority and Schedule buttons, each with its own menu',
      'The + button shows on every screen size; on computers Home · Pinned · Activity float beside your tasks',
      'Pop-ups open as a centered panel on tablets and computers',
      'Categories are called categories everywhere; shopping lists keep the word "list"',
      'Task durations were removed',
    ],
    shots: [
      { src: 'whatsnew/1.24.0-add.jpg', caption: 'New add sheet' },
      { src: 'whatsnew/1.24.0-web.jpg', caption: 'Computer layout' },
    ],
  },
];
