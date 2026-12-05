// Life Todo — natural-language entry parser.
// parseEntry("refund box on Amazon by Monday at 3p") →
//   { title: "Refund box", cat: "shopping", store: "Amazon", refund: true, due: "2026-12-07", time: "15:00", ... }
// Pure function (no DOM), so it can be unit-tested in Node.
// Fields are only present when something was detected.

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WD = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const LISTS = { errands: 'errands', errand: 'errands', shopping: 'shopping', shop: 'shopping', home: 'household', household: 'household',
  chores: 'household', daily: 'daily', habits: 'daily', finance: 'finance', finances: 'finance', money: 'finance', desk: 'desk', laptop: 'desk', work: 'desk', gym: 'gym', fitness: 'gym', workouts: 'gym', training: 'gym', general: 'general', misc: 'general', other: 'general', travel: 'travel', trip: 'travel', trips: 'travel', vacation: 'travel' };

// Store name patterns → shopping list. Order matters (first match wins).
// v1.41: stores map to the 6 default shopping lists: Online, Groceries, Costco, Hardware store, Gear, Furniture.
const STORES = [
  ["costco|sam'?s club|bj'?s(?: wholesale)?|bulk store|wholesale|in bulk", 'Costco'],
  ["home depot|lowe'?s|ace hardware|hardware store|harbor freight|menards", 'Hardware store'],
  ["rei|dick'?s(?: sporting goods)?|sporting goods|outdoor store|patagonia|north face|backcountry|nike", 'Gear'],
  ["ikea|wayfair|west elm|crate (?:&|and) barrel|pottery barn|cb2|furniture store|ashley(?: furniture)?|article", 'Furniture'],
  ["amazon|etsy|ebay|chewy|temu|shein|aliexpress", 'Online'],
  ["grocery store|grocery|groceries|supermarket|safeway|trader joe'?s?|tj'?s|whole foods|kroger|ralphs|vons|sprouts|aldi|publix|h-?e-?b|wegmans|albertsons|food ?4 ?less|99 ranch|h ?mart|farmers'? market|qfc|target|walmart|cvs|walgreens|rite aid|dollar tree", 'Groceries'],
];
const BULK_ITEMS = /\b(toilet paper|tp|paper towels?|water bottles|sparkling water|la ?croix|trash bags|garbage bags|laundry detergent|detergent|diapers|wipes|dishwasher pods|kirkland)\b/i;
const GROCERY_ITEMS = /\b(milk|eggs?|bread|butter|cheese|yogurt|cream|bananas?|apples?|oranges?|berries|strawberries|grapes|lemons?|limes?|fruit|veggies|vegetables|lettuce|spinach|kale|tomato(es)?|onions?|garlic|potato(es)?|avocados?|carrots?|broccoli|peppers?|cucumbers?|chicken|beef|pork|steak|bacon|turkey|ham|fish|salmon|tuna|shrimp|tofu|rice|pasta|noodles|cereal|oatmeal|oats|granola|coffee( beans)?|tea|juice|soda|snacks?|chips|crackers|cookies|chocolate|ice cream|flour|sugar|salt|pepper|olive oil|cooking oil|vinegar|ketchup|mustard|mayo|sauce|salsa|hummus|peanut butter|jam|honey|toothpaste|toothbrush(es)?|floss|mouthwash|shampoo|conditioner|body wash|soap|hand soap|deodorant|razors?|lotion|sunscreen|tissues|kleenex|toilet paper|paper towels?|dish soap|sponges?|detergent|trash bags|diapers|wipes|groceries|dog food|cat food|cat litter|vitamins|medicine|advil|tylenol)\b/i;
const HARDWARE_ITEMS = /\b(screws?|nails|bolts|nuts and bolts|hinges?|anchors|wall anchors|hooks|paint|primer|paint ?brush(es)?|rollers?|caulk|spackle|sandpaper|drill( bits?)?|hammer|screwdriver|wrench|pliers|tape measure|duct tape|painter'?s tape|zip ties|glue|super ?glue|wd-?40|light ?bulbs?|batteries|extension cords?|power strip|outlet covers?|smoke detector|air filters?|furnace filter|lumber|plywood|2x4s?|pvc|pipe|plumbing|faucet|shower ?head|weather ?strip(ping)?|mulch|potting soil|soil|fertilizer|grass seed|hose|shovel|rake|ladder|tool ?box|tools?)\b/i;
const GEAR_ITEMS = /\b(tent|sleeping bags?|sleeping pad|backpack|day ?pack|hiking (boots|shoes|poles)|trekking poles|camp(ing)? (stove|chairs?|gear)|camping|headlamp|lantern|cooler|hydration pack|rain jacket|down jacket|fleece|base ?layers?|ski(s|ing)?( boots| goggles)?|snowboard|helmet|climbing (shoes|harness)|harness|chalk bag|carabiners?|crash pad|yoga mat|dumbbells?|kettlebells?|resistance bands|foam roller|boxing gloves|hand wraps|shin guards|mouth ?guard|running shoes|bike (lock|lights|pump)|wetsuit|life jacket|paddle|fishing (rod|gear))\b/i;
const FURNITURE_ITEMS = /\b(couch|sofa|sectional|loveseat|armchair|accent chair|chairs?|dining table|coffee table|side table|end table|desk|desk chair|office chair|dresser|nightstand|bed ?frame|headboard|mattress|bookshelf|bookcase|shelves|shelving|cabinet|wardrobe|tv stand|media console|ottoman|bench|bar stools?|stools?|rug|area rug|floor lamp|table lamp|lamp|mirror|curtains|blinds|futon|crib)\b/i;
const ONLINE_WORDS = /\b(online|order online|on amazon|on etsy|on ebay)\b/i;

// Personal places: Muok = Kevin's Muay Thai gym.
// Category keyword rules. "start" rules only match the first word(s); "any" match anywhere.
const RULES = [
  // v1.49 (first, so it wins ties): Travel — flights, stays, documents, packing, trips
  { cat: 'travel', start: /^(book (a |the |our |my )?(flights?|hotel|airbnb|vrbo|hostel|stay|rental car|car rental|train|cruise|trip)|pack (for|my|the|a|bags?|suitcase|luggage)|check in (for|to) (the |my |our )?(flight|hotel)|renew (my |our )?(passport|visa)|apply for (a |my )?(passport|visa|esta|global entry|tsa pre ?check)|plan (the |our |my |a )?(trip|vacation|itinerary|honeymoon|road trip))\b/i,
    any: /\b(flights?|airport|airline|boarding pass|layover|carry-?on|luggage|suitcase|packing list|hotel|airbnb|vrbo|hostel|resort|itinerary|passport|visas?|esta|global entry|tsa pre ?check|travel insurance|rental car|car rental|road trip|trip|vacation|honeymoon|getaway|cruise|frequent flyer|jet ?lag|currency exchange|travel adapter)\b/i },
  { cat: 'gym', start: /^(muok|gym|work ?out|lift(ing)?|run(?! errands?)\b|jog|swim|climb(ing)?|boulder(ing)?|yoga|pilates|spin|box(ing)?|kickbox(ing)?|muay ?thai|bjj|jiu.?jitsu|judo|karate|taekwondo|mma|wrestling|crossfit|barre|hiit|cardio|leg day|stretch(ing)?|train(ing)?|sparring|hike|cycling|bike ride|row(ing)?|tennis|pickleball|basketball|soccer|volleyball|badminton|squash|golf)\b/i,
    any: /\b(muok|gym|work ?out|muay ?thai|climbing|bouldering|rock climbing|yoga|pilates|spin class|boxing|kickboxing|bjj|jiu.?jitsu|judo|karate|mma|sparring|crossfit|lifting|weights|leg day|cardio|hiit|barre|swim(ming)?|running|jog(ging)?|5k|10k|marathon|tennis|pickleball|basketball|soccer|volleyball|climbing gym|dojo|personal trainer|pt session|fitness class)\b/i },
  { cat: 'finance', start: /^(pay|transfer|deposit|invest|rebalance|budget|file|reimburse|venmo|zelle|refinance|contribute|cancel subscription)\b/i,
    any: /\b(bills?|rent|mortgage|tax(es)?|401\s?k|ira|roth|hsa|fsa|invest(ment)?s?|rebalance|stocks?|portfolio|brokerage|budget|expenses?|reimburse(ment)?|venmo|zelle|paypal|credit card|bank|insurance|premium|invoice|paycheck|payroll|savings|loan|statement|subscription)\b/i },
  { cat: 'household', start: /^(clean|vacuum|wash|mop|dust|sweep|tidy|organize|declutter|fold|iron|mow|water|weed|fix|repair|replace|change|take out|empty|unload|load|scrub|wipe|make the bed|cook|meal prep|defrost|descale|hang|set ?up|install|assemble|mount|build|paint|caulk|seal|unclog|plunge|restock|put away|unpack|rearrange|move the|childproof|program|reset the|rekey|lubricate|oil the|trim|prune|rake|shovel|sanitize|disinfect|deep clean|steam|launder|re-?pot|feed the (cat|dog|fish)|walk the dog|clean up|pick up (the )?(toys|clothes|room))\b/i,
    any: /\b(laundry|dishes|dishwasher|vacuum|trash|garbage|recycling|bathroom|toilet|shower|kitchen|fridge|freezer|oven|stove|microwave|bedroom|closet|garage|yard|lawn|plants|sheets|bedding|windows|floors?|counter ?tops?|counters|gutters|filter|smoke detector|lightbulb|furnace|ac unit|sink|drain)\b/i },
  { cat: 'desk', start: /^(email|e-mail|reply|respond|write|draft|update|research|apply|submit|fill out|review|schedule|book|plan|print|scan|back ?up|sign up|register|renew|unsubscribe|read|study|learn|code|design|edit|send|message|slack|zoom|follow up|look up|google|compare|order online|download|upload)\b/i,
    any: /\b(email|e-mail|inbox|resume|cv|cover letter|spreadsheet|slides|deck|report|proposal|document|doc|online|website|laptop|computer|zoom|form|application|password|backup|photos|calendar|newsletter|portal|account)\b/i },
  { cat: 'errands', start: /^(pick up|drop off|drop|mail|ship|post|return library|get (a )?haircut|go to|visit|take .* to)\b/i,
    any: /\b(dmv|post office|usps|ups|fedex|pharmacy|prescription|dry ?clean(ing|ers)?|tailor|haircut|barber|salon|car ?wash|oil change|car service|tires?|smog|mechanic|dentist|doctor|dr\.?|vet|clinic|appointment|library|bank branch|notary|license|registration)\b/i },
];

// Places/rooms that mean "this is a household task"
const HOME_PLACE = /\b(?:at|around|in|for|inside|outside)\s+(?:the\s+|my\s+|our\s+)?(?:home(?!\s*depot)|house|apartment|apt|condo|place|flat|townhouse)\b|\b(?:around the house|at home(?!\s*depot)|home stuff|house chores?|household)\b/i;
const HOME_ROOM = /\b(kitchen|bathroom|bath|bedroom|living room|dining room|family room|guest room|nursery|office closet|closet|garage|yard|backyard|front yard|patio|balcony|deck|porch|driveway|basement|attic|laundry room|hallway|hall closet|pantry|fridge|freezer|garden|lawn|roof|gutters?|fence|carpet|rug|couch|sofa|mattress|bed sheets|curtains|blinds|windows?|walls?|ceiling|floors?|faucet|toilet|shower|tub|sink|drain|dishwasher|washer|dryer|oven|stove|microwave|thermostat|smoke (alarm|detector)|door ?lock|lock|locks|doorbell|wifi router|router|light ?bulbs?|lights|outlets?|furniture|shelves|shelf|bookshelf|tv mount)\b/i;

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const wdIndex = s => WEEKDAYS.findIndex(w => w.startsWith(s.trim().slice(0, 3).toLowerCase()));
// nth (1–4, or -1 = last) weekday of a month (month may run past 11)
const nthWd = (y, m, n, wd) => { if (n > 0) { const f = new Date(y, m, 1); return new Date(y, m, 1 + ((wd - f.getDay() + 7) % 7) + (n - 1) * 7); } const l = new Date(y, m + 1, 0); return new Date(y, m + 1, 0 - ((l.getDay() - wd + 7) % 7)); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// "cleans" → "clean", "washes" → "wash", "empties" → "empty", "does" → "do"
const deconj = w => /(sh|ch|x|ss|z|o)es$/i.test(w) ? w.slice(0, -2) : /[^aeiou]ies$/i.test(w) ? w.slice(0, -3) + 'y'
  : (/[^s]s$/i.test(w) && !/(us|is|ss)$/i.test(w)) ? w.slice(0, -1) : w;

export function parseEntry(input, { now = new Date(), stores = [], members = [] } = {}) {
  const out = {};
  let s = ' ' + String(input || '') + ' ';
  const take = (re, fn) => { s = s.replace(re, (...m) => { const r = fn(...m); return r === false ? m[0] : ' '; }); };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // 1. Explicit list: "#desk", "to my shopping list", "(finance)"
  take(/(?:^|\s)#(\w+)/i, (m, w) => LISTS[w.toLowerCase()] ? (out.cat = LISTS[w.toLowerCase()], true) : false);
  take(/\b(?:to|on|in|for) (?:the |my )?(errands?|shopping|home|household|chores|daily|habits|finances?|money|desk|laptop|work|gym|fitness|workouts|training|general|misc|other|travel|trips?|vacation) list\b/i, (m, w) => { out.cat = LISTS[w.toLowerCase()]; });

  // 1b. Collaborator (shared Household list): "Lara cleans up carpet stains", "Lara's turn to vacuum", "for Lara", "@Lara"
  for (const m of members) {
    const first = (m.name || '').trim().split(/\s+/)[0]; if (!first || first.length < 2) continue;
    const n = esc(first);
    const lead = new RegExp(`^\\s*${n}(?:'s turn to|\\s+(?:should|needs? to|has to|have to|will|can|could|must|to))?\\s+([a-z]+)`, 'i');
    const mm = s.match(lead);
    if (mm) { out.assignee = m.id; s = s.replace(lead, ' ' + deconj(mm[1]) + ' ').replace(/^\s*and\s+/i, ' '); break; }
    const tag = new RegExp(`(?:\\b(?:for|assign(?:ed)? to)\\s+|@)${n}\\b`, 'i');
    if (tag.test(s)) { out.assignee = m.id; s = s.replace(tag, ' '); break; }
  }

  // 2. Priority (v1.54: strongest wins — high > medium > low > optional; words that tag the task are dropped from the name,
  //    words that describe it are kept: "urgent: renew passport" → "Renew passport", "reply to urgent email" stays)
  const RANK = { optional: 1, low: 2, medium: 3, high: 4 };
  const setP = p => { if (!out.priority || RANK[p] > RANK[out.priority]) out.priority = p; };
  const raw = String(input || '');
  // ALL CAPS ("CALL THE BANK") means High; the name goes back to normal case (acronyms like DMV stay)
  const letters = raw.replace(/[^a-z]/gi, '');
  if (letters.length >= 6 && /\s/.test(raw.trim()) && letters === letters.toUpperCase()) { setP('high'); s = s.toLowerCase(); out.__caps = true; }
  // "!" at the end means High, and stays on the name ("work laptop!" / "work laptop important!" → "Work laptop!")
  let bang = '';
  take(/\s*(!+)\s*$/, (m, b) => { setP('high'); bang = b.length > 3 ? '!!!' : b; });
  take(/\s*(?:‼️?|❗️?|❕|🚨|🔥|⚠️?)+\s*/g, () => { setP('high'); });
  // tags: "(urgent)", "[p1]", "#important", "priority: high", "p2", "pri 3", "(low)", "[med]"
  const LV = { high: 'high', hi: 'high', urgent: 'high', important: 'high', critical: 'high', asap: 'high', p1: 'high', '1': 'high',
    medium: 'medium', med: 'medium', normal: 'medium', mid: 'medium', p2: 'medium', '2': 'medium', low: 'low', lo: 'low', p3: 'low', '3': 'low' };
  take(/[([]\s*(high|hi|urgent|important|critical|asap|p1|medium|med|normal|mid|p2|low|lo|p3)(?:\s+pri(?:ority)?)?\s*[)\]]/i, (m, w) => { setP(LV[w.toLowerCase()]); });
  take(/(?:^|\s)#(urgent|important|critical|asap|high|p1|medium|med|p2|low|p3)\b/i, (m, w) => { setP(LV[w.toLowerCase()]); });
  take(/\b(?:pri(?:ority)?|prio)\s*[:=]?\s*(high|hi|medium|med|normal|low|lo|1|2|3)\b/i, (m, w) => { setP(LV[w.toLowerCase()]); });
  take(/\b(p[123])\b/i, (m, w) => { setP(LV[w.toLowerCase()]); });
  // Low, said as "not urgent" etc. — checked before the High words so "urgent" in it doesn't count
  take(/\b(not (?:urgent|important|a priority|pressing|time.sensitive)|low[- ]pri(?:ority)?|lowpri|no rush|no hurry|someday|some day|one day|whenever(?: i (?:can|get (?:a chance|around to it)))?|when i (?:can|get (?:a chance|around to it|time))|at some point|eventually|backlog|when convenient|low prio)\b/i, () => { setP('low'); });
  // High
  take(/\b(asap|a\.s\.a\.p\.?|as soon as possible|right away|right now|immediately|high[- ]priority|top priority|highest priority|time[- ]sensitive|must do|must-do|do not miss|don'?t miss)\b/i, () => { setP('high'); });
  take(/\bfirst thing(?: in the morning)?\b/i, () => { setP('high'); out.time ||= '09:00'; });   // "first thing tomorrow" = High, 9 am
  const HI = 'urgent(?:ly)?|important|critical|emergency|crucial|vital|priority';
  take(new RegExp(`^\\s*(${HI})\\s*(?:[:\\-–—,]+\\s*|\\s+(?=\\S))`, 'i'), (m, w) => {   // at the start: dropped when followed by ":" / "-" or written in caps
    setP('high'); if (!/[:\-–—,]/.test(m) && !/^[A-Z]+$/.test(w) && !out.__caps) return false;
  });
  take(new RegExp(`\\s*[,\\-–—:;]*\\s*\\b(${HI})\\s*$`, 'i'), () => { setP('high'); });   // at the end: a tag, dropped
  if (new RegExp(`\\b(${HI.replace('|priority', '')})\\b`, 'i').test(s)) setP('high');   // in the middle ("reply to urgent email"): kept in the name
  // Medium
  take(/\b(medium|med|normal|mid)[- ]pri(?:ority)?\b|\bsoonish\b/i, () => { setP('medium'); });
  take(/^\s*(?:(?:please|pls|plz)\s+)?(?:don'?t|do not|dont)\s+forget\s+(?:to\s+|the\s+|about\s+(?:the\s+)?)?|^\s*(?:(?:please|pls|plz)\s+)?remember\s+to\s+|^\s*reminder\s*[:\-–—]\s*/i, () => { setP('medium'); });
  // v1.53: Optional — "camera (optional)", "climbing gear?", "maybe …", "if I have time", "nice to have"
  take(/\(\s*(?:optional|opt\.?|maybe|if time|if needed|nice to have|bonus|not required|tbd)\s*\)/i, () => { setP('optional'); });
  take(/\s*\?+(?=\s|$)/, () => { setP('optional'); });   // a question mark after the thing ("climbing gear?")
  take(/^\s*(?:maybe|perhaps|possibly|might|optional(?:ly)?|opt)\s*[:,\-–—]?\s+(?:(?:we|i)\s+(?:should|could|can)\s+)?/i, () => { setP('optional'); });
  take(/\b(optional|optionally|nice to have|nice-to-have|if (?:i|we) (?:have|get) (?:the )?time|if (?:there'?s )?time|if possible|if needed|if (?:i|we) need (?:it|them|to)|not required|not essential|no pressure|bonus points?|maybe|possibly|perhaps)\b/i, () => { setP('optional'); });

  // 3. Amount — removed in v1.54 ("$120" stays in the name as typed)

  // 4. Repeats
  take(/\b(every ?day|daily|each day|every morning|every night|nightly|each morning|each night)\b/i, () => { out.daily = true; });
  // v1.51: weekly repeats on given days — the first one is due on the next of those days (today counts)
  const nextOf = wds => { for (let k = 0; k < 7; k++) { const d = addDays(today, k); if (wds.includes(d.getDay())) return d; } return today; };
  const weekly = wds => { wds = [...new Set(wds)].sort(); out.recur = wds.length === 1 ? { n: 1, unit: 'week', wd: wds[0] } : { n: 1, unit: 'week', wds }; out.due = ymd(nextOf(wds)); };
  // "on the 20th of every month", "every 1st", "every 15th of the month"
  take(/\b(?:(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\s+of\s+(?:every|each|the)\s+month|(?:every|each)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)(?:\s+of\s+(?:the|every|each)\s+month)?)\b/i, (m, a, b) => {
    const md = Number(a || b); if (md < 1 || md > 31) return false;
    out.recur = { n: 1, unit: 'month', md }; let d = new Date(today.getFullYear(), today.getMonth(), Math.min(md, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()));
    if (d < today) d = new Date(today.getFullYear(), today.getMonth() + 1, Math.min(md, new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate())); out.due = ymd(d);
  });
  // "every other Monday" → every 2 weeks on Monday
  take(new RegExp(`\\b(?:every|each)\\s+other\\s+${WD}\\b`, 'i'), (m, w) => { const wd = wdIndex(w); out.recur = { n: 2, unit: 'week', wd }; out.due = ymd(nextOf([wd])); });
  // "weekdays" / "on weekends" (plural) mean every week
  take(/\b(?:on\s+)?weekdays\b/i, () => { if (out.recur) return false; weekly([1, 2, 3, 4, 5]); });
  take(/\b(?:on\s+)?weekends\b/i, () => { if (out.recur) return false; weekly([0, 6]); });
  const monthlyWords = /\b(monthly|every month|each month|of (?:the|every|each) month)\b/i.test(s);
  // "every first Monday (of the month)", "every last Friday", "on the 2nd Tuesday of every month"
  take(new RegExp(`\\b(?:every|each|on the${monthlyWords ? '|on|the' : ''})${monthlyWords ? '?' : ''}\\s*(first|1st|second|2nd|third|3rd|fourth|4th|last)\\s+${WD}s?(?:\\s+of\\s+(?:the|every|each)\\s+month)?\\b`, 'i'), (m, nth, w) => {
    const n = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 }[nth.toLowerCase()], wd = wdIndex(w);
    out.recur = { n: 1, unit: 'month', nth: n, wd };
    for (let k = 0; k < 3; k++) { const y = today.getFullYear(), mo = today.getMonth() + k, d = nthWd(y, mo, n, wd); if (d >= today) { out.due = ymd(d); break; } }
  });
  // "every weekday", "every weekend"
  take(/\bevery\s+(weekday|week ?day|work ?day)s?\b/i, () => weekly([1, 2, 3, 4, 5]));
  take(/\bevery\s+weekends?\b/i, () => weekly([0, 6]));
  // "every Monday", "every Tuesday and Thursday", "every Mon, Wed & Fri"
  const WDS = `${WD}s?(?:\\s*(?:,|&|and|\\+)\\s*${WD}s?)*`;
  take(new RegExp(`\\b(?:every|each)\\s+(${WDS})\\b`, 'i'), (m, list) => weekly(list.split(/\s*(?:,|&|and|\+)\s*/i).map(wdIndex).filter(i => i >= 0)));
  // "Mon and Thu", "Tue, Thu" (two or more days) also mean every week
  take(new RegExp(`\\b(?:on\\s+)?(${WD}s?(?:\\s*(?:,|&|and|\\+)\\s*${WD}s?)+)\\b`, 'i'), (m, list) => { if (out.recur) return false; weekly(list.split(/\s*(?:,|&|and|\+)\s*/i).map(wdIndex).filter(i => i >= 0)); });
  // "Mondays", "on Mondays and Thursdays" (plural weekdays mean every week)
  take(new RegExp(`\\b(?:on\\s+)?((?:mon|tues|wednes|thurs|fri|satur|sun)days(?:\\s*(?:,|&|and)\\s*(?:mon|tues|wednes|thurs|fri|satur|sun)days)*)\\b`, 'i'), (m, list) => { if (out.recur) return false; weekly(list.split(/\s*(?:,|&|and)\s*/i).map(wdIndex).filter(i => i >= 0)); });
  take(/\b(?:every\s+other\s+week|biweekly|bi-weekly|every 2 weeks|every two weeks|fortnightly)\b/i, () => { out.recur = { n: 2, unit: 'week' }; });
  take(/\bevery\s+(\d+|two|three|four|six)\s+(day|week|month)s?\b/i, (m, n, u) => {
    const num = { two: 2, three: 3, four: 4, six: 6 }[n.toLowerCase()] || Number(n); out.recur = { n: num, unit: u.toLowerCase() };
  });
  take(/\b(?:every\s+(week|month|year|quarter)|(weekly|monthly|yearly|annually|quarterly))\b/i, (m, a, b) => {
    const u = (a || b).toLowerCase();
    if (out.recur?.unit === 'month' && /month/.test(u)) return;   // v1.51: "monthly … last Friday" / "the 20th of every month" already set
    out.recur = /quarter/.test(u) ? { n: 3, unit: 'month' } : /year|annual/.test(u) ? { n: 12, unit: 'month' } : { n: 1, unit: /month/.test(u) ? 'month' : 'week' };
  });

  // 5. Dates
  const setDue = d => { out.due = ymd(d); };
  const PRE = '(?:\\b(?:by|on|due|before|this|for|until|til|till)\\s+)?';
  take(new RegExp(`${PRE}\\b(today|tonight|this evening|tomorrow|tmrw|tmr)\\b`, 'i'), (m, w) => {
    w = w.toLowerCase();
    if (w === 'today') setDue(today);
    else if (w === 'tonight' || w === 'this evening') { setDue(today); out.time ||= w === 'tonight' ? '20:00' : '18:00'; }
    else setDue(addDays(today, 1));
  });
  take(/\b(?:by\s+|on\s+|due\s+)?(?:the\s+)?(?:end of (?:the )?week|eow|this weekend|the weekend|weekend|end of (?:the )?month|eom|next week|next month)\b/i, (m) => {
    m = m.toLowerCase(); const dow = today.getDay();
    if (/end of (the )?week|eow/.test(m)) setDue(addDays(today, (5 - dow + 7) % 7));
    else if (/weekend/.test(m)) setDue(addDays(today, (6 - dow + 7) % 7));
    else if (/end of (the )?month|eom/.test(m)) setDue(new Date(today.getFullYear(), today.getMonth() + 1, 0));
    else if (/next week/.test(m)) setDue(addDays(today, ((1 - dow + 7) % 7) || 7));
    else if (/next month/.test(m)) setDue(new Date(today.getFullYear(), today.getMonth() + 1, 1));
  });
  take(/\b(?:in|within)\s+(\d+|a|an|one|two|three|four|five|a couple(?: of)?|a few)\s+(day|week|month)s?\b/i, (m, n, u) => {
    const num = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[n.toLowerCase()] || (/couple/i.test(n) ? 2 : /few/i.test(n) ? 3 : Number(n));
    const d = new Date(today);
    if (/month/i.test(u)) d.setMonth(d.getMonth() + num); else d.setDate(d.getDate() + num * (/week/i.test(u) ? 7 : 1));
    setDue(d);
  });
  take(new RegExp(`(?:\\b(?:by|on|due|before|this|next|until|til|till|for)\\s+)?(?:(?:the\\s+)?(next|this|coming)\\s+)?\\b${WD}\\b`, 'i'), (m, _q, w) => {
    if (out.recur && out.due) return false; // "every monday" already handled
    const i = wdIndex(w); let diff = (i - today.getDay() + 7) % 7;
    if (diff === 0 && /\bnext\b/i.test(m)) diff = 7;   // v1.51: "friday" said on a Friday is today; "next friday" is a week away
    setDue(addDays(today, diff));
  });
  take(new RegExp(`(?:\\b(?:by|on|due|before|until|for)\\s+)?\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i'), (m, mon, d, y) => {
    const mi = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
    let dt = new Date(y ? Number(y) : today.getFullYear(), mi, Number(d));
    if (!y && dt < today) dt = new Date(today.getFullYear() + 1, mi, Number(d));
    setDue(dt);
  });
  take(/\b(?:by|on|due|before|until|for)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i, (m, d) => {
    let dt = new Date(today.getFullYear(), today.getMonth(), Number(d));
    if (dt < today) dt = new Date(today.getFullYear(), today.getMonth() + 1, Number(d));
    setDue(dt);
  });
  take(/(?:\b(?:by|on|due|before|until|for)\s+)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b|\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*$/i, (m, a, b, c, a2, b2, c2) => {
    const mo = Number(a || a2) - 1, d = Number(b || b2), y = c || c2;
    if (mo > 11 || d > 31) return false;
    let dt = new Date(y ? (String(y).length === 2 ? 2000 + Number(y) : Number(y)) : today.getFullYear(), mo, d);
    if (!y && dt < today) dt = new Date(today.getFullYear() + 1, mo, d);
    setDue(dt);
  });

  // 5b. v1.51: a repeat plus a date — remember the day ("every 2 weeks on Saturday" → Saturdays, "monthly on the 15th" → the 15th)
  if (out.recur && out.due) {
    const d = new Date(out.due + 'T00:00:00');
    if (out.recur.unit === 'week' && out.recur.wd === undefined && !out.recur.wds) out.recur.wd = d.getDay();
    if (out.recur.unit === 'month' && !out.recur.md && !out.recur.nth) out.recur.md = d.getDate();
  }

  // 6. Times: "at 3p", "3:30 pm", "15:00", "noon", "in the morning"
  take(/\b(?:at|@|by|around|before)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m?\.?|p\.?m?\.?)(?=\s|$|[,.!])/i, (m, h, mi, ap) => {
    let hr = Number(h) % 12; if (/^p/i.test(ap)) hr += 12; if (hr > 23 || Number(mi || 0) > 59) return false;
    out.time = `${pad(hr)}:${mi || '00'}`;
  });
  take(/\b(?:at|@|by|around|before)\s+(\d{1,2}):(\d{2})\b/i, (m, h, mi) => {
    if (Number(h) > 23) return false; let hr = Number(h); if (hr >= 1 && hr <= 7) hr += 12; out.time = `${pad(hr)}:${mi}`;
  });
  take(/\b(?:at|@)\s+(\d{1,2})(?=\s|$)(?!\s*(?:am|pm|%|\/|st|nd|rd|th|days?|weeks?))/i, (m, h) => {
    let hr = Number(h); if (hr < 1 || hr > 12) return false; if (hr <= 7) hr += 12; out.time = `${pad(hr)}:00`;
  });
  take(/\b(?:at\s+)?(noon|midday|midnight)\b/i, (m, w) => { out.time = /mid(night)/i.test(w) ? '23:59' : '12:00'; });
  take(/\b(?:in the |this |at )?(morning|afternoon|evening|night|after work)\b/i, (m, w) => {
    if (out.daily) return false; out.time ||= { morning: '09:00', afternoon: '15:00', evening: '18:00', night: '20:00', 'after work': '18:00' }[w.toLowerCase()];   // v1.51: night, after work
  });
  // v1.51: a weekly repeat whose time already passed today starts at its next day ("every weekday at 9am" typed at 2pm → Monday)
  if (out.time && out.recur?.unit === 'week' && (out.recur.wds || out.recur.wd !== undefined) && out.due === ymd(today)) {
    const [h, mi] = out.time.split(':').map(Number), at = new Date(today); at.setHours(h, mi);
    if (at <= now) { const wds = out.recur.wds || [out.recur.wd]; for (let k = 1; k <= 7; k++) { const d = addDays(today, k); if (wds.includes(d.getDay())) { out.due = ymd(d); break; } } }
  }
  if (out.time && !out.due) {
    const [h, mi] = out.time.split(':').map(Number);
    const at = new Date(today); at.setHours(h, mi);
    out.due = ymd(at > now ? today : addDays(today, 1));
  }

  // 6b. Home location ("at home", "around the house", "in the kitchen" keeps the room in the title)
  take(/\s+(?:at|around|in|inside)\s+(?:the\s+|my\s+|our\s+)?(?:home(?!\s*depot)|house|apartment|apt|condo|place|flat)\b|\s+around the house\b/i, () => { out.atHome = true; });
  if (HOME_PLACE.test(s)) out.atHome = true;

  // 7. Store
  let storeText = '';
  const fuzzy = x => esc(x).replace(/'/g, "'?").replace(/([^'])s$/i, "$1'?s");
  const storePats = [...stores.filter(x => !STORES.some(([, n]) => n === x)).map(x => [fuzzy(x), x]), ...STORES];
  for (const [pat, name] of storePats) {
    const re = new RegExp(`(?:(?:\\b(?:at|from|on|via|to|in|through)|@)\\s*(?:the\\s+)?)?\\b(?:${pat})(?:\\s+(?:store|run|order))?(?=\\s|$|[,.!])`, 'i');
    const hit = s.match(re); if (!hit) continue;
    // a bare brand after a household verb ("assemble IKEA dresser") isn't a shopping trip
    const prep = /^\s*(?:at|from|on|via|to|in|through|@)/i.test(hit[0]);
    if (!prep && RULES.find(r => r.cat === 'household').start.test(s.trim())) break;
    out.store = name; storeText = hit[0].replace(/^\s*(?:at|from|on|via|to|in|through|@)\s+(?:the\s+)?/i, '').trim(); s = s.replace(re, ' '); break;
  }

  // 8. Refund / return
  if (/\b(refunds?|refunded|returns?|returning|exchange|send(ing)? back|rma)\b/i.test(s) && !/\breturn(ing)?\b.*\b(call|calls|email|text|message|favor|library|book|books|home|trip|flight|visit|serve)\b/i.test(s)) {
    out.refund = true;
  }

  // 9. Category
  const body = s.trim();
  const shopVerb = /^(buy|purchase|order|restock|re-?order|grab|get|pick up|we need|need( to buy| more)?|we'?re out of|out of|running low on|low on|stock up on)\b/i;
  if (!out.cat) {
    if (out.daily) out.cat = 'daily';
    else if (out.refund || out.store) out.cat = 'shopping';
    else if (/^(buy|purchase|order|restock|re-?order|we need|need to buy|we'?re out of|out of|running low on|low on|stock up on)\b/i.test(body)) out.cat = 'shopping';
    else if (/^(call|text|phone|facetime|ring)\b/i.test(body)) { out.cat = 'errands'; out.ctx = ['phone']; }
    else {
      // score each list: a leading verb counts 2, a keyword anywhere 1 (finance keywords count 2 — money words are a strong signal)
      let best = null, bestScore = 0;
      for (const r of RULES) {
        let sc = (r.start.test(body) ? 2 : 0) + (r.any.test(body) ? (r.cat === 'finance' || r.cat === 'travel' ? 2 : 1) : 0);   // v1.49: travel words are a strong signal too
        if (r.cat === 'household') sc += (out.atHome ? 3 : 0) + (HOME_ROOM.test(body) ? 1 : 0);   // "at home" is a strong signal
        if (sc > bestScore) { best = r.cat; bestScore = sc; }
      }
      if (bestScore >= 2) out.cat = best;
      else if (GROCERY_ITEMS.test(body) && (shopVerb.test(body) || body.split(/\s+/).length <= 3)) out.cat = 'shopping';
      else if (best) out.cat = best;
    }
  }
  // collaborators only exist on the shared Household list
  if (out.assignee) { if (!out.cat) out.cat = 'household'; else if (out.cat !== 'household') delete out.assignee; }
  if (out.cat === 'shopping' && !out.store) {   // v1.41: pick a default shopping list from the words
    if (ONLINE_WORDS.test(String(input || ''))) out.store = 'Online';
    else if (FURNITURE_ITEMS.test(body)) out.store = 'Furniture';
    else if (GEAR_ITEMS.test(body)) out.store = 'Gear';
    else if (HARDWARE_ITEMS.test(body)) out.store = 'Hardware store';
    else if (BULK_ITEMS.test(body)) out.store = 'Costco';
    else if (GROCERY_ITEMS.test(body)) out.store = 'Groceries';
  }
  if (/\b(online|on (my|the) laptop|on (my|the) computer)\b/i.test(s) && out.cat !== 'shopping') { out.ctx = ['laptop']; }
  else if (out.atHome && out.cat !== 'shopping') out.ctx = ['home'];
  delete out.atHome;

  // 10. Title cleanup
  let t = s;
  if (out.cat === 'shopping') {
    t = t.replace(/\b(online|on amazon)\b/i, ' ');
    t = t.replace(/^\s*(buy|purchase|order|restock|re-?order|grab|get|pick up|we need|need to buy|need more|need|we'?re out of|out of|running low on|low on|stock up on)\s+(some\s+|more\s+|a\s+|an\s+)?/i, ' ');
    // v1.45: quantities aren't tracked any more — "2 milk" stays as typed
  }
  t = t.replace(/\s+/g, ' ').replace(/^[\s,;:.\-–—]+/, '').trim();
  for (let i = 0; i < 3; i++) t = t.replace(/\s*\b(by|on|at|from|for|due|before|until|til|till|in|the|to|and|this|next|every)\s*$/i, '').replace(/^\s*(to|and)\s+/i, '').replace(/[\s,;:.-]+$/, '').trim();
  if (!t && storeText) t = storeText;   // v1.51: "grocery run saturday" keeps a name
  if (!t && out.priority) t = raw.trim().replace(/[!?]+$/, '');   // v1.54: the whole entry was a priority word ("important") — keep it as the name
  if (out.__caps) t = t.replace(/\b(dmv|irs|usps|ups|tsa|atm|id|pto|hsa|fsa|ira|401k|cvs|ikea|rei|tv|ac|hvac|ssn|dds|pdf|ceo|hr|uk|nyc|sf)\b/gi, w => w.toUpperCase());
  delete out.__caps;
  out.title = t ? cap(t) + bang : '';
  out.changed = out.title !== String(input || '').trim();
  return out;
}

// v1.41: which default shopping list a shopping item belongs in, from its words alone (used when the
// category is already Shopping but the text had no store or buying verb, e.g. "hiking boots").
export function shopListFor(text) {
  const t = String(text || '');
  for (const [pat, name] of STORES) if (new RegExp(`\\b(?:${pat})\\b`, 'i').test(t)) return name;
  if (ONLINE_WORDS.test(t)) return 'Online';
  if (FURNITURE_ITEMS.test(t)) return 'Furniture';
  if (GEAR_ITEMS.test(t)) return 'Gear';
  if (HARDWARE_ITEMS.test(t)) return 'Hardware store';
  if (BULK_ITEMS.test(t)) return 'Costco';
  if (GROCERY_ITEMS.test(t)) return 'Groceries';
  return null;
}
