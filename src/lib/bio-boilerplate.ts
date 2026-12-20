/**
 * Author-bio detector used by the excerpt and meta resolvers
 * (`blog-excerpt.ts`), which hand it plain, entity-decoded text. Imports only
 * the import-free `sentence-boundary.ts`.
 *
 * A text is bio when any sentence that starts in its first 400 characters
 * (D-21) claims the author's own career tenure (a), the author's own military
 * background (b), or puts Thryv or HomeVestors in the author's résumé (c). The author is the subject or the possessor (I,
 * my, me) or the sentence states a persona literal. Other people's service or
 * tenure, metaphors and idioms, software deployments, market or trend
 * statements and an employer that only anchors an anecdote stay topical.
 */
import { firstSentence } from './sentence-boundary'

const BOILERPLATE_SCAN_LENGTH = 400
const BIO_MENTION_SCAN = 160

// The persona facts the writer prompt hands the model, each as digits and a
// word. bio-persona-facts.test.ts reads these three lines and fails when they
// stop matching src/lib/stats.ts (the headline tenure) or the résumé data (the
// Thryv tenure and the service span).
const PERSONA_TENURE = ['10', 'ten'] as const
const THRYV_TENURE = ['8', 'eight'] as const
const SERVICE_SPAN = ['2005', '2011'] as const

/** A word that may open a sentence: both cases of its first letter. */
const capital = (word: string) =>
  `[${word.charAt(0).toUpperCase()}${word.charAt(0)}]${word.slice(1)}`
const digitsOrWord = ([digits, word]: readonly [string, string]) => `(?:${digits}|${capital(word)})`

// Leading non-letters and non-digits (quotes, dashes, leftover markers), any
// entity left after the resolvers' single decode (`&amp;nbsp;` decodes to the
// literal `&nbsp;`), any HTML tag left in the text (`<p>I spent …`) and an
// ordered-list marker (`1. `, `2) `, `(3) `, `#4: `, `a. `, `iv) `), dropped
// from the start of every sentence before the tests so they cannot hide an
// opener. A leading count is kept: "<n>+ years in revenue operations taught me
// …" is a count the tenure forms read (a marker is up to three digits, one
// letter or a roman numeral, then `.`, `)` or `:` and a space before a word).
const LEADING_MARKUP =
  /^(?:&(?:#\d+|#x[\da-f]+|[a-z]+);|<\/?[a-z][a-z\d]{0,9}(?:\s[^<>]{0,200})?>|(?:\d{1,3}|[a-z]|[ivx]{2,4})[.):](?=\s+[^\s\p{N}])|[^\p{L}\p{N}])+/iu
const WHITESPACE_RUN = /\s+/g

// The forms are case-sensitive, so a sentence with no case signal
// (single-case "I HAVE OVER …", "i have over …", "i was a 25B in the guard",
// or title case "I Have Over … Years In …") is re-cased before the tests:
// lower case, a capital first letter, the pronoun I, and the names, units and
// titles the forms key on. The pronoun (with its contractions: "I’ve", "I'm")
// and tokens with a digit ("25B", "10+") carry no case signal.
const CASELESS =
  /(?<![\p{L}\p{N}'’])(?:[Ii](?:['’](?:m|ve|d|ll))?(?![\p{L}\p{N}])|\p{L}*\p{N}[\p{L}\p{N}]*)/gu
const HAS_LOWER = /\p{Ll}/u
const HAS_UPPER = /\p{Lu}/u
const WORDS = /\p{L}{2,}/gu
const LOWER_INITIAL = /^\p{Ll}/u
const FIRST_LETTER = /^([^\p{L}\p{N}]*)(\p{Ll})/u
const PRONOUN_I =
  /(?<![\p{L}\p{N}'’/-])i(?=['’](?:m|ve|d|ll)(?![\p{L}\p{N}])|(?![\p{L}\p{N}'’/.-]))/gu
const PROPER_SPELLING: Record<string, string> = {
  'u.s.': 'U.S.',
  'us army': 'US Army',
  'united states': 'United States',
  texas: 'Texas',
  thryv: 'Thryv',
  homevestors: 'HomeVestors',
  america: 'America',
  'army it': 'Army IT',
  'military it': 'military IT',
  army: 'Army',
  'national guard': 'National Guard',
  'the guard': 'the Guard',
  iraq: 'Iraq',
  '25b': '25B',
  'information technology specialist': 'Information Technology Specialist',
  'it specialist': 'IT Specialist',
  'franchise operations analyst': 'Franchise Operations Analyst',
  'revenue operations consultant': 'Revenue Operations Consultant',
  'channel operations lead': 'Channel Operations Lead',
  'sales operations analyst': 'Sales Operations Analyst',
  'business systems specialist': 'Business Systems Specialist',
  'digital marketing associate': 'Digital Marketing Associate',
  crm: 'CRM',
  cpq: 'CPQ',
  salesforce: 'Salesforce',
  hubspot: 'HubSpot',
}
const PROPER_NAMES = new RegExp(
  `\\bu\\.s\\.|\\b(?:${Object.keys(PROPER_SPELLING)
    .filter((name) => name !== 'u.s.')
    .map((name) => name.split(' ').join('\\s+'))
    .join('|')})\\b`,
  'g'
)

// The forms below read one sentence of the 400-character head at a time.
// They are case-sensitive (with `iu`, \p{Lu} also matches lower case), so a
// word that can open the sentence spells both cases. Each is anchored at the
// sentence start or led by a literal word, and every gap is bounded ({0,n},
// n <= 200) or a run of one character class the next token cannot start with.
// A test is therefore at most (sentence length) x (largest bound) steps, not
// linear: a run of spaces between two `\s+` tokens, or between `\s+` and a
// bounded gap, is where that product shows, so the head's whitespace runs are
// collapsed to one space first. With the head cut at 400 characters a call
// costs a bounded amount of work; bio-boilerplate.test.ts times adversarial
// heads against a plain one.

// Counts: any count ("<n>", "<n>+", "<n>-plus", a number word, "a dozen"; at
// most three digits, so a long digit run costs nothing), and a career-length
// count (five and up) for forms that name no field, where only the length
// says it is a career.
const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty'
const COUNT_WORDS = NUMBER_WORDS.replace(/\b[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`)
const LONG_COUNT_WORDS = COUNT_WORDS.slice(COUNT_WORDS.indexOf('[Ff]ive'))
const DOZEN = '(?:[Aa]\\s+)?[Dd]ozen'
const COUNT = `(?:\\d{1,3}(?:\\+|-plus)?|(?:${COUNT_WORDS})(?:-plus)?|${DOZEN})`
const LONG_COUNT = `(?:(?:[5-9]|[1-9]\\d)(?:\\+|-plus)?|(?:${LONG_COUNT_WORDS})(?:-plus)?|${DOZEN})`
// The long tenure unit ("a …", "two …", "my …", "the last …"), one constant
// shared by every tenure pattern: years-single-source.test.ts allow-lists
// exactly one occurrence of the word in this file.
const LONG_UNIT = '(?:[Aa]|[Tt]wo|[Mm]y|[Tt]he(?:\\s+(?:last|past))?)\\s+decades?'
// "… and change", "… or so", "… and a half" after the count or the unit.
const ROUGHLY = '(?:\\s+(?:and\\s+change|or\\s+so|and\\s+a\\s+half))?'
const YEARS = `(?:${COUNT}[\\s-]+(?:years?|yrs?)|${LONG_UNIT}(?:-plus)?)${ROUGHLY}\\b`
const LONG_YEARS = `(?:${LONG_COUNT}[\\s-]+(?:years|yrs)|${LONG_UNIT}(?:-plus)?)${ROUGHLY}\\b`
const QUALIFIER =
  '(?:(?:[Nn]early|[Aa]lmost|[Aa]bout|[Rr]oughly|[Aa]round|[Cc]lose\\s+to|[Mm]ore\\s+than|[Oo]ver|[Ww]ell\\s+over|[Jj]ust\\s+over|[Aa]t\\s+least|[Ss]ome)\\s+)?(?:(?:[Mm]ost|[Mm]uch|[Tt]he\\s+bulk)\\s+of\\s+)?(?:[Tt]he\\s+(?:last|past|better\\s+part\\s+of|course\\s+of)\\s+)?'

// Workplaces and fields. The employer is a workplace, not a modifier or a
// possessor ("at Thryv", not "Thryv’s biggest customer", "Thryv headquarters",
// "HomeVestors events", "HomeVestors franchise owners"). The Army includes
// its U.S. forms and is not an organisation named after it ("the Army Corps
// of Engineers"); in the service forms (SERVICE_UNIT), lower-case "army"
// counts too ("I joined the army", "my army years"), but not "an army of
// SDRs".
const FIELD =
  '(?:[Rr]evenue\\s+[Oo]p(?:eration)?s|[Rr]ev\\s?[Oo]ps|[Ss]ales\\s+[Oo]p(?:eration)?s|[Mm]arketing\\s+[Oo]p(?:eration)?s|[Bb]usiness\\s+[Ss]ystems|[Oo]perations|[Ss]ales|[Mm]arketing|[Aa]nalytics|[Cc]onsulting|[Ee]nablement|[Ss]oftware|[Tt]ech(?:nology)?|SaaS|B2B|IT|[Ii]ndustry|[Ff]ield|[Tt]renches|[Bb]usiness)'
const EMPLOYER_NAME = '(?:Thryv|HomeVestors)'
const EMPLOYER_PLACE = `${EMPLOYER_NAME}(?:\\s+of\\s+America)?\\b(?!['’])(?!\\s+(?:headquarters|HQ|offices?|events?|conferences?|summits?|meetups?|booths?|customers?|clients?|users?|reps?|franchise(?:\\s+(?:owners?|locations?|offices?))?|franchisees?|partners?|accounts?|products?|platform|software|apps?|data|stores?|locations?|sites?|campus|buildings?)\\b)`
// "with Thryv" as the author's employer, not "with HomeVestors franchise
// owners": nothing but punctuation or a time or role word after it.
const EMPLOYER_WITH = `with\\s+(?:the\\s+)?${EMPLOYER_PLACE}(?=\\s*(?:[,;:.!?—–)]|$)|\\s+(?:for|since|as|in|from|until|through|and|before|after|now|ever|full-time)\\b)`
const ARMY = '(?:(?:Texas|U\\.\\s?S\\.|US|United\\s+States)\\s+)?Army'
const ARMY_ANY = `(?:${ARMY}|army(?!\\s+of\\b))`
const SERVICE_UNIT = `(?:${ARMY_ANY}(?:\\s+National\\s+Guard)?|National\\s+Guard|Guard|military)`
const UNIT = `(?:${SERVICE_UNIT}|uniform)`
// The unit as a place of service, not an organisation or a modifier: "the
// National Guard Bureau", "a National Guard recruiter".
const UNIT_NP = `(?:the\\s+${SERVICE_UNIT}|(?:the\\s+)?(?:Texas\\s+)?(?:Army\\s+)?National\\s+Guard)(?![\\p{L}'’])(?!\\s+(?!National\\s)\\p{Lu}\\p{Ll})(?!\\s+(?:recruit|bureau|contract|procure|vendor|budget|account|customer|client|market|surplus|store|shop|museum|podcast|book|film|movie|show|website|ad|ads|advert|commercial|event|office|headquarter|HQ|building|base)\\p{Ll}*)`

// A career role: "a RevOps veteran", "an analyst", "the sales ops lead", "a
// soldier"; not "a HubSpot customer", "a youth league coach", "a homeowner".
const ROLE_NOUN =
  '(?:veteran|vet|pro|professional|practitioner|operator|leader|analyst|consultant|specialist|manager|director|administrator|admin|marketer|seller|engineer|architect|strategist)'
const AS_ROLE = `\\s+as\\s+(?:an?|the)\\s+(?:[\\p{L}&/-]+\\s+){0,3}?(?:${ROLE_NOUN}|soldier|lead|head|rep|representative|associate|coordinator|supervisor|officer|contractor|employee|SDR|BDR|AE)s?\\b`
// The scope word ends its noun phrase (or heads a team, function or system):
// "in sales operations for …", "Salesforce integration", not "the sales
// kickoff party", "the IT budget", "the field hockey league". SCOPE_END is
// that end after a career verb ("worked in sales operations for <n> years");
// TAIL_END is the end of a tenure tail, where the main verb, the author or a
// clause may follow ("<n> years in revenue operations taught me", "… of
// experience running RevOps, I …").
const CAREER_GERUND =
  '(?:building|running|leading|managing|fixing|drawing|planning|mapping|tuning|auditing|cleaning\\s+up|doing|working(?:\\s+(?:in|on|with))?|selling|designing|rebuilding|owning|automating|administering|implementing|integrating|analy[sz]ing|optimi[sz]ing|untangling|repairing|maintaining|scaling|supporting)'
const SCOPE_NEXT = `for|at|with|in|across|since|and|or|as|on|of|that|who|which|where|longer|ever|now|full-time|professionally|${ROLE_NOUN}s?|teams?|work|roles?|functions?|orgs?|organi[sz]ations?|departments?|integrations?|automation|programs?|leadership|operations|systems|ops|engineering|strategy|management|processes`
const PHRASE_END = '\\s*(?:[,;:.!?—–…)]|$)'
const SCOPE_END = `\\b(?=\\s+(?:${SCOPE_NEXT})\\b|${PHRASE_END})`
const TAIL_END = `\\b(?=\\s+(?:${SCOPE_NEXT}|I|my|me|but|so|then|to|into|from|through|under|behind|before|after|until|while|when|because|including|plus|mostly|mainly|alone|now|still|taught|teach(?:es)?|showed|shown|gave|given|made|shaped|convinced|left|proved|proven|reminded|turned|has|have|had|is|are|was|were|means|mean|will|would|can|could|also|really|just|only|never|always|all|both|began|begin|begins|grew|became|become|boil|boils|come|comes|add|adds|look|looks|feel|feels|go|goes|run|runs|span|spans|stand|stands|sit|sits|tell|tells|say|says|count|counts|amount|amounts|translate|translates|cover|covers|matter|matters|leave|leaves|keep|keeps|give|gives)\\b|\\s+(?:${CAREER_GERUND}|helping|learning|watching|trying|teaching|making|getting|keeping|chasing|wrangling|turning)\\b|\\s+\\p{Ll}+ly\\b|\\s+\\p{Ll}{2,}ed\\b|${PHRASE_END})`
// What follows the count when the years are a career (CAREER_TAIL): "of (…)
// experience", "' experience", "of RevOps work/roles", "in revenue
// operations", "at Thryv", "in the Army", "as a <role>". The experience word,
// the field and the unit end their noun phrase (TAIL_END): "<n> years of
// customer service data", "… of consulting fees", "… in the field hockey
// league", "… in the IT budget process", "… with the Army surplus store" are
// not a career. Where the years are already the author's (AUTHOR_TAIL), a tool
// ("in Salesforce") or any capitalised workplace ("at Acme", not "at Thryv’s
// customer") also counts.
const CAREER_TAIL = `(?:(?:['’]\\s+|\\s+of\\s+)(?:[\\p{L}&/-]+\\s+){0,6}?(?:experience|expertise|service|consulting)${TAIL_END}|\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${FIELD}\\s+(?:work|roles?|jobs?)\\b|\\s+(?:in|inside|within|across)\\s+(?:(?:the|this|my)\\s+)?(?:[\\p{L}\\p{N}&/-]+\\s+){0,2}?(?:${FIELD}|${UNIT})${TAIL_END}|\\s+(?:at|with|for|in)\\s+(?:the\\s+)?(?:${EMPLOYER_PLACE}|${UNIT}${TAIL_END})|${AS_ROLE})`
const AUTHOR_TAIL = `(?:${CAREER_TAIL}|\\s+in\\s+(?:[\\p{L}&/-]+\\s+){0,2}?(?:Salesforce|CRM)\\b|\\s+(?:at|with|for)\\s+(?!${EMPLOYER_NAME}['’])\\p{Lu})`
// "of RevOps", "of revenue ops under my belt": a field with nothing after it
// but punctuation, the author or a verb ("<n> years of sales data" is data).
const OF_FIELD = `\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${FIELD}(?:\\s+(?:work|experience|roles?|jobs?))?(?=\\s*(?:[,;:.!?—–…]|$)|\\s+(?:I|and|under|behind|has|have|taught|showed|made|gave|shaped)\\b)`
// Career work: the objects a career is made of, and the gerunds that build a
// career from them ("fixing broken systems", "running RevOps", "building
// revenue systems"); "waiting for a CRM" is not one.
const CAREER_OBJECT =
  '(?:[Rr]evenue\\s+(?:[Ss]ystems|[Oo]perations)|[Rr]ev\\s?[Oo]ps|[Ss]ales\\s+[Oo]p(?:eration)?s|[Bb]usiness\\s+[Ss]ystems|pipelines)'
const WORK_SCOPE = `(?:${FIELD}|${CAREER_OBJECT}|${UNIT}|systems|CRMs?|Salesforce|HubSpot|pipelines?|teams?|forecasts?|comp\\s+plans?|territor(?:y|ies)|reports|dashboards|integrations?)`
const CAREER_GERUND_PHRASE = `(?:${CAREER_GERUND}\\s+(?:[\\p{L}&/'’-]+\\s+){0,3}?${WORK_SCOPE}\\b|doing\\s+(?:this|that|it)\\b)`
// A verb whose object is career work: "worked in sales operations", "managed
// Salesforce integration", "run RevOps teams", "been at HomeVestors", "earned
// my living in revenue operations". A board seat, a fantasy league, a
// marriage, a user group or a desk is not.
const CAREER_VERB =
  "(?:worked|served|spent|led|managed|built|run|ran|done|been|lived|sold|fixed|designed|owned|operated|administered|consulted|(?:earned|made)\\s+(?:a|my)\\s+living)\\b(?:\\s+(?!(?:and|but|so|because|while|when)\\b)[\\p{L}&/'’-]+){0,5}?\\s+"
const CORE_SCOPE = `(?:${FIELD}|${CAREER_OBJECT}|${UNIT})${SCOPE_END}`
const CAREER_PREDICATE = `(?:${CAREER_VERB}${WORK_SCOPE}${SCOPE_END}|(?:worked|served|been)\\s+(?:(?:at|for)\\s+(?:the\\s+)?${EMPLOYER_PLACE}|${EMPLOYER_WITH}))`
// A noun the author is "a <n>-year …" of: "a <n>-year RevOps veteran", not
// "a <n>-year customer of HubSpot".
const CAREER_NOUN = `(?:${ROLE_NOUN}|${FIELD})\\b`

// The author as a word: I, I'm, I've, I'd, I'll (AUTHOR_I), plus me, my,
// myself, mine (FIRST_PERSON). Not the numeral of "Type I" or "World War I",
// the I of "I/O" or "I-9", or a letter inside a word ("AI", "CI/CD").
const NOT_NUMERAL =
  '(?<!\\b(?:[Tt]ype|[Pp]hase|[Tt]ier|[Ss]tage|[Ll]evel|[Cc]lass|[Pp]art|[Ww]ar|[Tt]itle|[Ss]eries|[Cc]hapter|[Ss]ection)\\s)'
const AUTHOR_I = `(?<![\\p{L}\\p{N}'’/-])${NOT_NUMERAL}I(?:['’](?:m|ve|d|ll))?(?![\\p{L}\\p{N}'’/-])`
const FIRST_PERSON = new RegExp(`${AUTHOR_I}|\\b[Mm](?:e|y|yself|ine)\\b`, 'u')
// People other than the author: relatives, friends, clients, reps, hires.
const PEOPLE =
  '(?:father|mother|dad|mom|parents?|grand(?:father|mother|pa|ma|parents?)|brothers?|sisters?|siblings?|uncles?|aunts?|sons?|daughters?|husband|wife|spouse|partner|cousins?|friends?|neighbou?rs?|family|clients?|customers?|colleagues?|co-?workers?|reps?|SDRs?|BDRs?|AEs?|managers?|boss|candidates?|hires?|mentors?|teammates?|peers?|buddy|team|students?|recruits?|vendors?)'
// The author as the main clause's subject or possessor, not the possessor of
// someone else ("my clients have changed").
const MAIN_AUTHOR = `(?:${AUTHOR_I}|\\b[Mm]e\\b|\\b[Mm]y\\b(?!\\s+(?:\\p{Ll}+\\s+)?${PEOPLE}\\b))`
// An impersonal main clause after a fronted tenure: "…, one thing is clear",
// "…, the lesson is simple", "…, here's my take".
const MAIN_IMPERSONAL =
  "(?:(?:[Oo]ne|[Tt]he)\\s+(?:(?:big|biggest|main|first|clearest|hardest|only|simple|same|real)\\s+)?(?:thing|lesson|pattern|rule|truth|takeaway|constant|mistake)s?\\b|(?:[Hh]ere|[Tt]here)(?:['’]s|\\s+is)\\b|[Ii]t(?:['’]s|\\s+is)\\s+(?:clear|obvious|simple)\\b)"
const PERFECT_I = "I(?:['’]ve|\\s+have)"

// (a) The author's career tenure, in any form.
// "I have over <n>+ years in revenue operations", "I've got/had …", "I bring …
// of experience", "I've had <n> years to …", "I've got over … of RevOps behind
// me". With no field named, only a career-length count: "I have <n> years of
// pipeline data" is not a career.
const HAS_YEARS = new RegExp(
  `^I(?:\\s+(?:have|had|bring|hold|carry)|['’](?:ve|d))(?:\\s+(?:got|had))?\\s+${QUALIFIER}(?:${YEARS}(?:${AUTHOR_TAIL}|\\s+(?:under\\s+my\\s+belt|behind\\s+me)\\b|${OF_FIELD})|${LONG_YEARS}(?:\\s*(?:[,;:.!?—–…]|$)|\\s+(?:and|to)\\b))`,
  'u'
)
// Years the author put in: "I've logged more than … in revenue operations",
// "I did <n> years in the Army", "I put <n> years into Thryv’s channel
// program", "I've racked up … in RevOps", "I've put in more than <n> years
// across …". "I put <n> years of data into the warehouse" is not a career.
const PUT_IN_YEARS = new RegExp(
  `^I(?:['’](?:ve|d)|\\s+(?:have|had))?\\s+(?:also\\s+)?(?:logged|clocked(?:\\s+in)?|racked\\s+up|put\\s+in|put|did|done|gave|given|devoted|dedicated)\\s+${QUALIFIER}${YEARS}(?:${AUTHOR_TAIL}|\\s+(?:into|to)\\s+(?:the\\s+)?(?:${EMPLOYER_NAME}|${FIELD}|${SERVICE_UNIT})\\b|${OF_FIELD})`,
  'u'
)
// The author's tenure as a verb: "I've spent <n> years at Thryv", "I spent
// the last <n> years fixing broken systems", "I have worked in RevOps for <n>
// years", "When I was at Thryv, I managed Salesforce integration … for <n>
// years", "I've been doing this for over …", "…, and I have run RevOps teams
// for over …", "I have been in RevOps longer than … — over <n> years", "I've
// watched revenue operations evolve from the inside for <n> years". The
// object is career work: "I spent <n> years waiting for a
// CRM", "I have served on the board of a veterans charity for <n> years",
// "I've been married for …", "I've used Salesforce for …" are not.
const CAREER_TENURE = new RegExp(
  `(?:^(?:When\\s+I\\s+was\\s+(?:at|with)\\s+[^!?]{1,60}?,?\\s+)?|[,;]\\s+(?:and\\s+|but\\s+)?)I(?:['’]ve|\\s+have)?\\s+(?:also\\s+)?(?:spent\\s+${QUALIFIER}${YEARS}(?:${AUTHOR_TAIL}|\\s+${CAREER_GERUND_PHRASE})|(?:${CAREER_VERB}${CORE_SCOPE}|(?:worked|served|been)\\s+(?:(?:at|for)\\s+(?:the\\s+)?${EMPLOYER_PLACE}|${EMPLOYER_WITH}))[^,.!?;:]{0,40}?\\s+for\\s+${QUALIFIER}${YEARS}|${CAREER_PREDICATE}[^,.!?;:]{0,40}?\\s+for\\s+${QUALIFIER}${LONG_YEARS}|(?:been\\s+doing|done)\\s+(?:this|that|it)\\b[^,.!?;:]{0,20}?\\s+for\\s+${QUALIFIER}${LONG_YEARS}|${CAREER_PREDICATE}[^.!?;:]{0,80}?\\s[—–]\\s+${QUALIFIER}${YEARS}\\s*(?:[.!?…]|$)|(?:watched|seen)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:${FIELD}|${CAREER_OBJECT})\\b[^,.!?;:]{0,30}?\\bfrom\\s+the\\s+inside\\b[^,.!?;:]{0,30}?\\s+for\\s+${QUALIFIER}${YEARS})`,
  'u'
)
// "I'm a <n>-year RevOps veteran" (a career-length count and a career noun),
// "I'm a RevOps leader with <n> years in …", "I'm <n> years deep in revenue
// operations", "I'm going into my <ordinal> year in …" (MY_YEARS).
const SELF_YEARS = new RegExp(
  `^I(?:['’]m|\\s+am)\\s+(?:an?\\s+(?:${LONG_COUNT}[\\s-]+year\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${CAREER_NOUN}|[^,.!?;:]{0,60}?\\bwith\\s+${QUALIFIER}${YEARS}${AUTHOR_TAIL})|${QUALIFIER}${YEARS}\\s+(?:deep\\s+)?(?:in|into)\\s+(?:(?:my|the)\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:${FIELD}|${CAREER_OBJECT}|career)\\b)`,
  'u'
)
// "As someone who has spent <n> years in RevOps, I …", "As a <n>-year
// veteran, I …", "As the person who ran sales operations at Thryv for <n>
// years, I …", "As a revenue operations professional with <n> years of
// experience, I …", "As someone with <n> years in RevOps, I …". "Being a
// <n>-year customer of HubSpot, I …" and "As someone who has spent <n> years
// trying to …" are not a career.
const AS_SOMEONE = new RegExp(
  `^(?:As|Being)\\s+(?:(?:someone|(?:an?|the)\\s+[^,.!?]{1,60}?)\\s+with\\s+${QUALIFIER}${YEARS}(?:${CAREER_TAIL}|${OF_FIELD})|an?\\s+(?:[\\p{L}&/-]+\\s+){0,3}?${LONG_COUNT}[\\s-]+year\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${CAREER_NOUN}|(?:someone|(?:the|a|an)\\s+(?:person|one|guy))\\s+who(?:['’]s|\\s+has)?\\s+(?:spent|worked|been|ran|run|led|managed|served)\\s+(?:[^,.!?]{0,60}?\\b${YEARS}(?:${CAREER_TAIL}|\\s+${CAREER_GERUND_PHRASE})|(?:[^,.!?]{0,40}?\\b)?(?:${FIELD}|${EMPLOYER_PLACE})[^,.!?]{0,40}?\\bfor\\s+${QUALIFIER}${YEARS}))[^,.!?]{0,80},\\s*${AUTHOR_I}`,
  'u'
)
// "<n> years in revenue operations taught me …", "<n> years at Thryv showed
// me …", "<n> years of RevOps work has shown me …", "Spending … in revenue
// ops has made me …", and with a career-length count an activity ("<n> years
// of fixing CRMs taught me …"; any "of <word>ing", so "<n> years of billing
// records taught me …" counts too, a known gap). "… shaped how I …",
// "… means I …" and "A <n>-year run in revenue operations has taught me …"
// count too.
const YEARS_TAUGHT_ME = new RegExp(
  `^(?:(?:[Ss]pending|[Hh]aving\\s+spent|[Pp]utting\\s+in)\\s+)?(?:[Aa]n?\\s+)?${QUALIFIER}(?:${YEARS}(?:\\s+(?:run|stint|career|tenure))?(?:${AUTHOR_TAIL}|${OF_FIELD}|\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,6}?work\\b)|${LONG_YEARS}\\s+(?:of\\s+\\p{Ll}+ing\\b|${CAREER_GERUND_PHRASE}))[^.!?]{0,80}?\\b(?:(?:taught|showed|shown|gave|given|convinced|left|shaped|made|proved|proven|reminded|turned)\\s+(?:me|how\\s+I)|means\\s+(?:that\\s+)?I)\\b`,
  'u'
)
// A fronted tenure: "With/After/In/Over <n> years in RevOps(,) I …", "After
// … of building sales systems, here's …", "With <n> years of RevOps under my
// belt, I …". The years are the author's when the main clause is the
// author's or impersonal. A third-party or population subject is a market
// period, not a career: "After <n> years in SaaS, a company’s CRM is …",
// "Over the last <n> years in B2B SaaS, buying committees have grown …".
const FRONTED_YEARS = new RegExp(
  `^(?:[Ww]ith|[Aa]fter|[Ii]n|[Dd]uring|[Oo]ver|[Aa]cross|[Ff]or|[Ff]rom|[Ff]ollowing|[Hh]aving\\s+(?:spent|worked|served))\\s+(?:(?:my|the|those|these)\\s+)?${QUALIFIER}(?:(?:first|last|past)\\s+)?${YEARS}(?:${CAREER_TAIL}|${OF_FIELD}|\\s+(?:of\\s+)?${CAREER_GERUND_PHRASE})[^,.!?]{0,80}?(?:,\\s*(?:${MAIN_AUTHOR}|${MAIN_IMPERSONAL})|\\s${AUTHOR_I})`,
  'u'
)
// "Having worked in revenue operations for <n>+ years, I …", "Having served
// with the Guard for <n> years, I …".
const HAVING_YEARS = new RegExp(
  `^[Hh]aving\\s+(?:worked|been|served|spent\\s+time)\\s+(?:in|at|with|as)\\s+(?:(?:the|an?)\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:${FIELD}|${SERVICE_UNIT}|${EMPLOYER_NAME})\\b[^,.!?;:]{0,40}?\\bfor\\s+${QUALIFIER}${YEARS}[^,.!?]{0,40},\\s*${MAIN_AUTHOR}`,
  'u'
)
// A bare tenure joined to the author: "<n> years in revenue operations and I
// still …", "<n> years of building revenue systems and I still …"; "<n> years
// in, the function still …" is not the author's.
const YEARS_AND_I = new RegExp(
  `^${QUALIFIER}${YEARS}(?:${CAREER_TAIL}|\\s+(?:of\\s+)?${CAREER_GERUND_PHRASE})\\s*,?\\s+and\\s+${MAIN_AUTHOR}`,
  'u'
)
// The persona's tenure in its field ("<n>+ years in revenue operations",
// "more than <n> years in business systems") as a fragment ("<n>+ years in
// revenue operations and business systems. That is how long …") or fronted
// before the author or an impersonal clause ("After <n>+ years in revenue
// operations, one thing is clear"). With a verb, YEARS_TAUGHT_ME decides. A market
// statement stays: "Over <n> years in revenue operations, buyer committees
// have doubled", "More than <n> years in revenue operations is now a common
// job requirement".
const PERSONA_FIELD =
  '(?:[Rr]evenue\\s+[Oo]p(?:eration)?s|[Rr]ev\\s?[Oo]ps|[Bb]usiness\\s+[Ss]ystems)'
const PERSONA_FIELD_YEARS = new RegExp(
  `^(?:(?:[Ww]ith|[Aa]fter|[Oo]ver|[Aa]cross|[Ff]or|[Ff]ollowing|[Hh]aving\\s+spent)\\s+)?(?:(?:[Mm]ore\\s+than|[Oo]ver|[Ww]ell\\s+over)\\s+${digitsOrWord(PERSONA_TENURE)}|${digitsOrWord(PERSONA_TENURE)}(?:\\+|-plus))[\\s-]+years\\s+(?:in|of)\\s+${PERSONA_FIELD}\\b(?:\\s+(?:and|&)\\s+${FIELD})?(?:\\s*(?:[.!?…:;—–]|$)|[^,.!?]{0,80},\\s*(?:${MAIN_AUTHOR}|${MAIN_IMPERSONAL}))`,
  'u'
)
// The persona's Thryv tenure ("<n> years at Thryv", "<n> years of sales
// operations at Thryv") opening the sentence, fronted or bare, whatever the
// main clause. The words before "at Thryv" are not checked, so "<n> years of
// data at Thryv" reads as the tenure too (a known gap).
const PERSONA_THRYV_YEARS = new RegExp(
  `^(?:(?:[Ww]ith|[Aa]fter|[Oo]ver|[Aa]cross|[Ff]or|[Ff]ollowing|[Hh]aving\\s+spent)\\s+)?${digitsOrWord(THRYV_TENURE)}[\\s-]+years\\s+(?:(?:of|in|running|doing|leading|managing)\\s+[^,.!?;:]{1,40}?\\s+)?(?:at|with)\\s+Thryv\\b`,
  'u'
)
// A career-length fronted tenure at any workplace, with the author's I after
// the comma: "Over <n> years at a SaaS company, I learned …", "After <n> years
// in Salesforce, I've …". A small count ("Over <n> years at Acme, I watched
// …", "After <n>+ years at a startup, I learned …"), no workplace ("Over the
// last <n> years, I have watched CAC double") or a tool ("After <n> years with
// the same CRM, I finally rebuilt it") is a span of time, not a career.
const FRONTED_WORKPLACE = new RegExp(
  `^(?:[Ww]ith|[Aa]fter|[Dd]uring|[Oo]ver|[Aa]cross|[Ff]or|[Ff]ollowing|[Hh]aving\\s+(?:spent|worked|served))\\s+${QUALIFIER}${LONG_YEARS}\\s+(?:(?:at|for|with(?!\\s+(?:the\\s+same|this|that|our|one)\\b))\\s+[^,.!?]{1,80}|in\\s+(?:[\\p{L}&/-]+\\s+){0,2}?(?:Salesforce|CRM)\\b[^,.!?]{0,80}),\\s*${AUTHOR_I}`,
  'u'
)
// Years the author owns: "My <n> years at Thryv taught me …", "In my <n> years
// of consulting, …", "In my <n>-plus years running RevOps, …", "my <n>-year
// career", "My <n>-year run at Thryv", "My career in revenue operations
// spans <n>+ years", "My background: <n>+ years in …", "My background is <n>
// years of …", "my <ordinal> year in revenue operations" (fifth and up), and
// "my" with the long unit ("My … in revenue operations has been …").
const ORDINAL =
  '(?:fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|(?:[5-9]|[1-9]\\d)(?:th|st|nd|rd))'
const MY_YEARS = new RegExp(
  `\\b[Mm]y\\s+(?:${QUALIFIER}(?:(?:first|last|past)\\s+)?${YEARS}(?:${AUTHOR_TAIL}|\\s+${CAREER_GERUND_PHRASE}|\\s+(?:taught|showed|gave|have|has)\\b|\\s*,)|${COUNT}-year\\s+(?:career|tenure|stint|run)\\b|(?:career|tenure)\\b[^,.!?;:]{0,80}?\\b${YEARS}|(?:background|experience|résumé|resume|story)(?:\\s*[:—–]|\\s+(?:is|was|includes))\\s*${QUALIFIER}${YEARS}|${ORDINAL}\\s+year\\s+(?:in|at|with|as|of|doing|running|building|working(?:\\s+(?:in|at|for))?)\\s+(?:(?:the|an?)\\s+)?(?:[\\p{L}&/-]+\\s+){0,3}?(?:${FIELD}|${CAREER_OBJECT}|${EMPLOYER_PLACE}|${SERVICE_UNIT})\\b)|\\b(?=[Mm]y\\s)${LONG_UNIT}(?:-plus)?(?:${AUTHOR_TAIL}|\\s+${CAREER_GERUND_PHRASE}|\\s+(?:taught|showed|gave|has|have|was)\\b)`,
  'u'
)
// A field the author has done for years: "Revenue operations has been my job
// for over <n> years", "Sales operations at Thryv was my job for <n> years",
// "For <n>+ years, revenue operations and business systems have been my day
// job", "Revenue ops has paid my bills for <n>-plus years".
const MY_WORK = '(?:has|have)\\s+been\\s+my|(?:was|is)\\s+my'
const MY_JOB = new RegExp(
  `\\b(?:${MY_WORK})\\s+(?:day\\s+)?(?:job|career|work|profession|trade)\\s+for\\s+${QUALIFIER}${YEARS}|^(?:${FIELD}|${CAREER_OBJECT})\\b[^,.!?;:]{0,30}?\\b(?:has|have)\\s+paid\\s+my\\s+bills\\s+for\\s+${QUALIFIER}${YEARS}|^(?:[Ff]or|[Oo]ver)\\s+${QUALIFIER}${YEARS},[^.!?]{0,80}?\\b(?:${MY_WORK})\\s+(?:day\\s+)?(?:job|career|work|profession|trade)\\b`,
  'u'
)
const CAREER_ENTRY = `(?:first\\s+)?(?:started(?:\\s+out)?\\s+(?:in|at)|began\\s+(?:in|at)|got\\s+into|moved\\s+into|broke\\s+into|entered)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:${FIELD}|${CAREER_OBJECT})${SCOPE_END}`
// A career since a start year, up to 2029: "I've worked in RevOps since
// <year>", "I've been at HomeVestors since July <year>", "I've been building
// revenue systems (at SaaS companies) since <year>", "Since <year>, I've
// worked in …", "Since <year> I've made a living fixing revenue systems". The
// place must be career work: "I've been in Salesforce since …", "I've been at
// this desk since …", "I have used HubSpot since …", "I've tracked it since …"
// and "I've been running pipelines through the same scoring model since …"
// (SINCE_END) are not.
// After the career object only a workplace, a span or the year: "building
// revenue systems at SaaS companies since …", not a tool ("running pipelines
// through the same scoring model", "building pipelines on top of the same
// spreadsheet").
const SINCE_END = '\\b(?=\\s+(?:at|for|in|across|since|and|or)\\b|\\s*(?:[,;:.!?—–…)]|$))'
const START_YEAR = '(?:\\p{Lu}\\p{Ll}+\\s+)?(?:19\\d\\d|20[0-2]\\d)\\b'
const SINCE_SCOPE = `(?:been\\s+(?:in|at|with)\\s+(?:the\\s+)?(?:${FIELD}|${CAREER_OBJECT}|${SERVICE_UNIT}|${EMPLOYER_PLACE})\\b|(?:been\\s+)?(?:work(?:ed|ing)\\s+(?:in|at|for|as)\\b|serv(?:ed|ing)\\s+(?:in|as)\\b|(?:built|building|run|running|led|leading|managed|managing|done|doing)\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${CAREER_OBJECT}${SINCE_END}|(?:made|earned)\\s+(?:a|my)\\s+living\\b))`
const SINCE_CAREER = new RegExp(
  `^${PERFECT_I}\\s+${SINCE_SCOPE}[^,.!?;:]{0,60}?\\bsince\\s+${START_YEAR}|^Since\\s+${START_YEAR},?\\s+${PERFECT_I}\\s+${SINCE_SCOPE}`,
  'u'
)
// "<n> years into my RevOps career, …", "<n> years into revenue ops, I …",
// "<n> years ago I took my first job in sales operations" (a career-length
// count; "<n> years ago I started using pivot tables" is a habit), "For
// <n> years I have worked in sales operations …", "Over the past <n>
// years, I've built pipelines …", "For <n>+ years I've lived inside CRMs"
// (a career-length count and career work; "For <n> years, I've watched buyers
// …" stays), "I've spent (most of) my career in …" and "Most of my career has
// been spent inside …" (a whole career, no count), "I've had a <n>-year career
// in …", "It's been <n> years since I started in sales operations", "It took
// me <n> years in RevOps to …", "The <n> years I've spent in revenue
// operations …", "In the … I've spent running revenue operations, …" and
// "<n> years — that's how long I've been in revenue operations".
const CAREER_CLAUSE = new RegExp(
  `^${QUALIFIER}${YEARS}\\s+into\\s+(?:(?:my|this|the)\\s+)?(?:[\\p{L}&/-]+\\s+){0,3}?(?:career\\b|(?:${FIELD}|job)\\b[^.!?]{0,60}?(?:,\\s*|\\s)${MAIN_AUTHOR})|^${QUALIFIER}${LONG_YEARS}\\s+ago,?\\s+I\\s+(?:(?:started|began|got\\s+my\\s+start)\\s+(?:out\\s+)?(?:in|at|as|with)\\b|(?:took|landed|got)\\s+my\\s+first\\s+(?:job|role|position)\\b)|^(?:[Ff]or|[Oo]ver|[Aa]fter|[Ww]ith|[Aa]cross)\\s+${QUALIFIER}(?:(?:first|last|past)\\s+)?${LONG_YEARS}\\s*,?\\s*I(?:['’]ve|\\s+have)?\\s+${CAREER_PREDICATE}|^I(?:['’]ve|\\s+have)?\\s+(?:spent|built)\\s+(?:(?:most|much|all|the\\s+bulk)\\s+of\\s+)?my\\s+(?:entire\\s+|whole\\s+|early\\s+)?career\\b|^(?:[Mm]ost|[Mm]uch|[Aa]ll|[Tt]he\\s+bulk)\\s+of\\s+my\\s+(?:(?:entire|whole|working|professional)\\s+)?career\\s+(?:has\\s+been|was|went)\\s+(?:spent\\s+)?(?:in|inside|at|with|on|into|building|running|fixing|working|doing|cleaning)\\b|^I(?:['’]ve|['’]d|\\s+have|\\s+had)?\\s+(?:had|built|enjoyed)\\s+an?\\s+${QUALIFIER}${COUNT}[\\s-]+year\\s+(?:career|tenure)\\b|^It(?:['’]s|\\s+has)\\s+been\\s+${QUALIFIER}${YEARS}\\s+since\\s+I\\s+(?:first\\s+)?(?:started|began|got|took|joined|entered|moved|landed|broke)\\b[^,.!?;:]{0,40}?\\b(?:${FIELD}|${CAREER_OBJECT}|${EMPLOYER_PLACE}|${SERVICE_UNIT}|career|first\\s+job)\\b|^It\\s+took\\s+me\\s+${QUALIFIER}${YEARS}(?:${AUTHOR_TAIL}|\\s+(?:of\\s+)?${CAREER_GERUND_PHRASE})|^(?:(?:[Ii]n|[Oo]ver|[Dd]uring|[Aa]cross|[Ff]or|[Aa]fter)\\s+)?(?:${LONG_UNIT}|(?:[Tt]he|[Tt]hose|[Tt]hese|[Aa]ll\\s+(?:the|those))\\s+(?:(?:last|past)\\s+)?${COUNT}[\\s-]+years)\\s+(?:that\\s+)?I(?:['’]ve|\\s+have|['’]d|\\s+had)?\\s+(?:spent|worked|been|put\\s+in)(?:${CAREER_TAIL}|\\s+${CAREER_GERUND_PHRASE})|^${QUALIFIER}${YEARS}\\s*[—–:,]\\s*that['’]s\\s+how\\s+long\\s+I(?:['’]ve|\\s+have)\\s+(?:been|worked|spent)(?:${CAREER_TAIL}|\\s+${CAREER_GERUND_PHRASE})`,
  'u'
)
// A gerund phrase as the subject, the author as its object: "Leading sales
// ops at Thryv for <n> years gave me …". "Running the same play for <n>
// years …" names no career work.
const GERUND_SUBJECT = new RegExp(
  `^(?:Leading|Running|Managing|Working|Doing|Building|Serving|Fixing)\\s+(?:[^,.!?;:]{0,40}?\\b)?(?:${FIELD}|${CAREER_OBJECT}|${EMPLOYER_NAME})\\b[^,.!?;:]{0,40}?\\bfor\\s+${QUALIFIER}${YEARS}[^.!?]{0,60}?${MAIN_AUTHOR}`,
  'u'
)
// A career start the author dates: "I started in revenue operations in <year>
// and …", "I got into sales in <year>", "Since I got into RevOps (in <year>),
// I've …". "I got into Salesforce in <year>" names a tool, not a career.
const CAREER_START = new RegExp(
  `^(?:I\\s+${CAREER_ENTRY}[^,.!?;:]{0,20}?\\bin\\s+${START_YEAR}|Since\\s+I\\s+${CAREER_ENTRY}(?:\\s+in\\s+${START_YEAR})?\\s*,\\s*${AUTHOR_I})`,
  'u'
)
// A tenure in a pronoun for the career work the previous sentence opens with:
// "Revenue operations is a discipline. I have over <n>+ years in it.",
// "Forecasts slip every quarter. I’ve spent <n> years fixing them." The
// antecedent is career work only: "Field hockey is fun. I have <n> years in
// it." and "We bought an old house. I spent <n> years fixing it." are not.
const PRONOUN_TENURE = new RegExp(
  `^I(?:\\s+(?:have|had)|['’](?:ve|d))?(?:\\s+(?:got|had|spent|put\\s+in|logged))?\\s+${QUALIFIER}(?:${YEARS}\\s+(?:in|at|into|with|on|of)\\s+(?:it|this|that|them)|${LONG_YEARS}\\s+${CAREER_GERUND}\\s+(?:it|this|that|them|those|these))(?=${PHRASE_END}|\\s+(?:and|now|already|so|because|since|myself)\\b)`,
  'u'
)
const CAREER_ANTECEDENT = new RegExp(
  `^(?:(?:[Tt]he|[Oo]ur|[Yy]our|[Mm]y|[Tt]his|[Tt]hat|[Tt]hese|[Tt]hose)\\s+)?(?:${CAREER_OBJECT}|[Rr]evenue\\s+[Oo]ps|[Mm]arketing\\s+[Oo]p(?:eration)?s|[Ss]ales\\s+[Ee]nablement|CRMs?|Salesforce|HubSpot|[Pp]ipelines?|[Ff]orecasts?|[Cc]omp\\s+plans?|[Tt]erritor(?:y|ies)|[Dd]ashboards|[Ii]ntegrations?)\\b`,
  'u'
)
const CAREER_FORMS = [
  HAS_YEARS,
  PUT_IN_YEARS,
  CAREER_TENURE,
  SELF_YEARS,
  AS_SOMEONE,
  YEARS_TAUGHT_ME,
  FRONTED_YEARS,
  HAVING_YEARS,
  YEARS_AND_I,
  PERSONA_FIELD_YEARS,
  PERSONA_THRYV_YEARS,
  FRONTED_WORKPLACE,
  MY_YEARS,
  MY_JOB,
  SINCE_CAREER,
  CAREER_CLAUSE,
  GERUND_SUBJECT,
  CAREER_START,
]

// Someone else leads the sentence: a relative, a friend, a client, a rep, a
// candidate ("My father served in the Army, and I learned discipline from
// him", "A client of mine served in the National Guard", "One of my reps is
// in the Guard", "My biggest client spent <n> years with Thryv", "My
// brother's deployment to Iraq …"). Their service, tenure and employer are
// theirs. The author's own possessed or stated service in the same sentence
// is still the author's: "My wife likes to say my years in the Army made me
// allergic to vague plans".
const OTHER_SUBJECT = new RegExp(
  `^(?:(?:[Mm]y|[Oo]ur)\\s+(?:(?:late|older|younger|own|best|biggest|first|former|new|old|favou?rite|top|lead|senior|newest|oldest)\\s+){0,2}${PEOPLE}(?:['’]s?)?\\b|(?:[Aa]n?|[Oo]ne|[Ss]ome|[Mm]any|[Mm]ost|[Tt]wo|[Ss]everal)\\s+(?:of\\s+(?:my|our)\\s+)?(?:\\p{Ll}+\\s+){0,2}?${PEOPLE}(?:\\s+of\\s+mine)?(?:\\s*,)?\\s+(?:who|served|deployed|was|is|were|are|came|retired|spent|has|had|worked|did|left|joined)\\b)`,
  'u'
)
const OWN_SERVICE = new RegExp(
  `\\b[Mm]y\\s+(?:(?:${ARMY_ANY}|military|Guard|National\\s+Guard)\\s+(?:service|career|years|days|time|tour|deployment|unit)|(?:years|time|days|service|tours?)\\s+(?:in|with)\\s+(?:the\\s+)?${UNIT})\\b|${AUTHOR_I}\\s+(?:also\\s+)?(?:served|enlisted|deployed)\\b`,
  'u'
)
// The persona's unit by its full name after a preposition, as the place of
// service and not as a modifier: "Lessons from the Texas Army National Guard
// apply to pipelines", not "the Texas Army National Guard recruiting ads".
const PERSONA_UNIT =
  /\b(?:[Ff]rom|[Ii]n|[Ww]ith|[Oo]f)\s+the\s+Texas\s+Army\s+National\s+Guard\b(?!['’]|\s+(?:\p{Lu}\p{Ll}|\p{Ll}+(?:ing|ers?|s)\b))/u

// (b) The author's military background, in a sentence with the author in it.
// The Army, the Guard or the military needs the author's service: a
// first-person service verb (AUTHOR_UNIT: "I served in the Army", "I was in
// the Guard", "I joined the U.S. Army", "I came up through the Army", "I
// retired from the Guard"), a fronted unit before the author (FRONTED_UNIT:
// "After the Army, I …", "Since leaving the Army in <year>, I've …", "Having
// served in the military, I …"), possession ("my Army years", "my army years",
// "my years in the Guard", "my time in uniform") or a lesson with the unit as
// the subject of the sentence or a clause ("The Army taught me", "Military
// service from <span> shaped how I …"; "A podcast about the Army taught me"
// and "Selling into Iraq taught me" are not). A description stays ("I like how
// planning works in the military", "I sell to customers in the military"),
// and so do metaphors and sayings ("the Army method"). Iraq needs the
// author's service too ("I served in Iraq", "I did a tour in Iraq", "my year
// in Iraq", "Iraq taught me"): "I worked with a reseller in Iraq" and "I spent
// last quarter onboarding a distributor in Iraq" stay. The persona's role,
// MOS and the uniform the author wore count; an adjective ("my uniform naming
// convention"), the present tense ("I wear a uniform of sorts at work") and
// someone else's uniform ("the uniform of a sales rep") are not the uniform.
const IT_SPECIALIST = '(?:IT|Information\\s+Technology)\\s+[Ss]pecialist\\b'
const PERSONA_SERVICE_UNIT =
  '(?:(?:Texas|U\\.\\s?S\\.|US)\\s+)?(?:Army(?:\\s+National\\s+Guard)?|National\\s+Guard|Guard)\\b'
const MILITARY_SERVICE = new RegExp(
  [
    `\\b[Mm]y\\s+(?:${ARMY_ANY}|[Mm]ilitary|Guard|National\\s+Guard)\\s+(?:service|career|background|experience|training|days|years|time|unit|tour|deployment|record)\\b`,
    `\\b[Mm]y\\s+(?:years|time|days|service|tours?|stint|enlistment)\\s+(?:in|with)\\s+(?:the\\s+)?${UNIT}\\b`,
    `\\b(?:[Mm]y|(?:[Aa]s|I\\s+was|I['’]m|I\\s+am)\\s+an?(?:\\s+former)?)\\s+(?:(?:years|time|days|work)\\s+(?:of|in)\\s+)?(?:[Mm]ilitary|${ARMY})\\s+IT\\b(?!\\s+(?:contractors?|vendors?|buyers?|customers?|consultants?)\\b)`,
    `\\b(?:in|from|into|through|out\\s+of)\\s+(?:the\\s+)?(?:[Mm]ilitary|${ARMY})\\s+IT\\b(?!\\s+(?:buyers?|departments?|budgets?|teams?|contracts?|procurement|markets?|customers?|vendors?|spend|leaders?)\\b)`,
    `\\bI\\s+(?:did|ran)\\s+(?:[Mm]ilitary|${ARMY})\\s+IT\\b`,
    `\\b[Mm]y\\s+(?:path|road|route|journey|career)\\b[^.!?;:]{0,40}?\\b(?:ran|went|led|came)\\s+through\\s+${UNIT_NP}`,
    `(?:^|[,;]\\s*(?:and\\s+|but\\s+)?)(?:(?:[Yy]ears|[Tt]ime|[Dd]ays)\\s+(?:of|in)\\s+)?(?:(?:[Tt]he|[Mm]y)\\s+)?(?:${ARMY_ANY}|[Mm]ilitary|Guard|National\\s+Guard|Iraq)(?:\\s+(?:life|service|training|years|days|IT(?:\\s+work)?))?(?:\\s+(?:from|between|in)\\s+[^,.!?;:]{1,30}?)?\\s+(?:taught|showed|gave|shaped|made|prepared|trained)\\s+(?:me|my|how\\s+I)\\b`,
    `\\b(?:I['’]m|I\\s+am|I\\s+was|[Aa]s)\\s+an?\\s+(?:(?:former|proud|retired|disabled)\\s+)?(?:combat|military|${ARMY}|war|Iraq(?:\\s+[Ww]ar)?)\\s+(?:veteran|vet)\\b`,
    `\\b(?:I['’]m|I\\s+am|I\\s+was|[Aa]s)\\s+an?\\s+(?:(?:former|proud|retired|disabled)\\s+)?(?:veteran|vet)(?=\\s*(?:[,;:.!?—–)]|$)|\\s+(?:and|who|myself|too|so|turned)\\b|\\s+of\\s+the\\s+(?:${ARMY}|National\\s+Guard|Guard|military|Iraq\\s+[Ww]ar)\\b)`,
    `\\b(?:I['’]m|I\\s+am|I\\s+was|[Aa]s\\s+an?)\\s+(?:an?\\s+)?(?:ex-|former\\s+)(?:military|${ARMY_ANY}|Guard(?:sman)?|soldier|service\\s?member)\\b`,
    `(?:${AUTHOR_I}(?:\\s+(?:was|got|had\\s+been|have\\s+been|also))?\\s+deployed|\\b[Mm]y\\s+(?:(?:first|second|last|only|combat|military|overseas|year-long)\\s+)?deployment)\\s+(?:to|in|into)\\s+(?:Iraq|Afghanistan|Kuwait|the\\s+Middle\\s+East|combat|a\\s+war\\s+zone)\\b`,
    // "The Guard unit I served with had one rule for radios …"
    `\\b(?:(?:${ARMY}|Guard|National\\s+Guard|[Mm]ilitary)\\s+(?:unit|company)|battalion|platoon|squad|brigade)\\s+(?:that\\s+)?I\\s+(?:served|deployed|trained|was\\s+stationed)\\s+(?:with|in|alongside)\\b`,
    `(?:\\b[Mm]y|${AUTHOR_I}\\s+(?:did|completed|served)\\s+(?:an?|one|${COUNT_WORDS}))\\s+(?:combat|military|wartime)\\s+deployments?\\b`,
    // A stint in Iraq: "I served in Iraq", "I spent a year downrange in Iraq";
    // a day, a week or a month is a trip ("I spent a month in Iraq setting up a
    // distributor’s CRM").
    `${AUTHOR_I}(?:\\s+(?:also|later|then|once|first))?\\s+(?:(?:served|was\\s+stationed|did)\\s+(?:(?:an?|one|${COUNT_WORDS}|several|many)\\s+(?:years?|months?|tours?|deployments?|stints?)\\s+)?|spent\\s+(?:(?:an?|one)\\s+(?:year|tour|deployment|stint)|(?:${COUNT_WORDS}|several|many)\\s+(?:years|months|tours|deployments|stints))\\s+)(?:(?:downrange|overseas|deployed)\\s+)?(?:as\\s+an?\\s+[^,.!?;:]{1,30}?\\s+)?(?:in|to)\\s+Iraq\\b`,
    '\\b[Mm]y\\s+(?:(?:first|second|last|only)\\s+)?(?:tours?|years?|months?|time|service|deployment|stint)\\s+in\\s+Iraq\\b',
    '\\bIraq\\s+(?:was|is)\\s+(?:where\\s+I\\s+(?:(?:first|really|finally)\\s+)?(?:served|deployed|learned|was\\s+stationed)\\b|my\\s+(?:(?:first|real|biggest|best|hardest|toughest)\\s+){0,2}(?:lesson|teacher|classroom|school|introduction|education|proving\\s+ground)\\b)',
    `${AUTHOR_I}\\s+(?:spent|was|were)\\s+(?:(?!who\\b)[\\p{L}'’-]+\\s+){0,4}?(?:deployed|stationed)\\s+(?:in|to)\\s+Iraq\\b`,
    `^In\\s+Iraq,?\\s+(?:${AUTHOR_I}|and\\s+later\\b)`,
    // "Deploying to Iraq with the Guard is still the hardest project I’ve …"
    '^(?:Deploying|Serving|Being\\s+deployed)\\s+(?:to|in)\\s+Iraq\\b',
    // The author's military job: "Twenty-five Bravo was my job in the Guard",
    // "Signal support in the National Guard was my first IT job". "My MOS" is
    // MY_MOS (military reading only).
    '\\b(?:[Tt]wenty-five|[Tt]wo-five|25)\\s+Bravo\\b',
    `\\b[Mm]y\\s+(?:(?:first|old|last|only|main)\\s+)?(?:[\\p{L}-]+\\s+)?(?:job|role|work|position)\\s+in\\s+${UNIT_NP}`,
    `\\bin\\s+${UNIT_NP}\\s+(?:was|is)\\s+my\\s+(?:(?:first|old|last|only|main)\\s+)?(?:[\\p{L}-]+\\s+)?(?:job|role|career|work)\\b`,
    // "I'm prior service", "As someone who wore the uniform, I …", "As someone
    // who served in the Guard, I …", "Like a lot of veterans, I came to …",
    // "Fellow veterans often ask me …" (the author is one of them).
    `${AUTHOR_I}(?:\\s+(?:am|was))?\\s+(?:an?\\s+)?prior[-\\s]service\\b`,
    `^(?:As|Being)\\s+(?:someone|(?:the|a|an)\\s+(?:person|one|guy))\\s+who(?:['’]s|\\s+has)?\\s+(?:wor[en]\\s+(?:the|a)\\s+uniform|served\\s+(?:in|with)\\s+(?:${UNIT_NP}|Iraq)|served\\s+(?:my|this|our)\\s+country|deployed\\s+(?:to|overseas)|enlisted)\\b[^,.!?]{0,60},\\s*${AUTHOR_I}`,
    `^Like\\s+(?:a\\s+lot\\s+of|lots\\s+of|many|most|other|plenty\\s+of|so\\s+many)\\s+(?:(?:other|fellow|former)\\s+)?(?:veterans|vets|soldiers|service\\s?members|Guardsmen)\\b(?:\\s+(?!(?:I|who|that|we|you)\\b)[\\p{L}-]+){0,4},\\s*${AUTHOR_I}`,
    '\\b[Ff]ellow\\s+(?:veterans|vets|soldiers|service\\s?members|Guardsmen)\\b',
    // The persona's IT Specialist title: as a fragment beside its unit or MOS
    // ("IT Specialist in the Guard, then sales ops: that is my path",
    // "Information Technology Specialist, Texas Army National Guard: that was
    // me"), or held by the author ("I was an IT Specialist", "As an IT
    // Specialist, I …", "I worked as …", "my time as a Guard IT Specialist",
    // "<n> years as an IT Specialist", "My first title was IT Specialist"). A
    // colleague's title stays: "I met with Dana (IT Specialist) …", "our help
    // desk lead, IT Specialist …", "the role (IT Specialist, part-time)", "I
    // asked our IT Specialist …", "I hired him as an IT Specialist".
    `(?:^|[,(—–:]\\s*)${IT_SPECIALIST}(?=\\s*\\(25B\\)|\\s*,\\s*(?:the\\s+)?${PERSONA_SERVICE_UNIT}|\\s+(?:in|with|for)\\s+(?:the\\s+)?(?:${PERSONA_SERVICE_UNIT}|military)\\b)`,
    `(?:(?:^|[,;—–(:]\\s*)[Aa]s|\\bI\\s+(?:was|am)|\\bI['’]m|\\bI\\s+(?:served|worked|started|began|enlisted|trained|spent\\b[^,.!?;:]{0,60}?|did\\b[^,.!?;:]{0,30}?)\\s+as|\\b(?:started|began)\\s+(?:out\\s+)?as|\\b[Mm]y\\s+(?:(?:first|old|last|former|only|military|Army)\\s+)?(?:job\\s+)?(?:title|role|job)\\s+(?:was|is)|\\b[Mm]y\\s+(?:time|years|days|stint|tour|service)\\s+as|\\b${YEARS}\\s+as)\\s+(?:(?:an?|the)\\s+)?(?:(?:former|retired)\\s+)?(?:(?:Army|Guard|National\\s+Guard|[Mm]ilitary)\\s+)?${IT_SPECIALIST}`,
    "\\b(?:[Aa]s|I\\s+was|I['’]m|I\\s+am)\\s+an?\\s+(?:former\\s+)?25B\\b",
    '\\(25B\\)',
    `${AUTHOR_I}(?:\\s+(?:have|had|also|once|proudly|still|first))?\\s+(?:wore|worn|traded|hung\\s+up|took\\s+off|put\\s+on)\\s+(?:the|a|my)\\s+(?:(?:Army|Guard|military)['’]s?\\s+)?uniform(?:\\s+of\\s+(?:the\\s+)?${SERVICE_UNIT})?\\b(?!\\s+of\\b)`,
    `${AUTHOR_I}\\s+(?:served|spent|did|put\\s+in)\\s+(?:[^,.!?;:]{0,20}?\\s+)?in\\s+uniform\\b`,
    '\\b(?:[Tt]raded|[Hh]ung\\s+up|[Ss]wapped)\\s+my\\s+(?:rifle|fatigues|combat\\s+boots|dog\\s+tags)\\b',
    '\\bserv(?:e|ed|ing)\\s+my\\s+country\\b',
    // The service span fronted, before the author or as a fragment in a
    // sentence of the author's: "From <span>, I kept networks running",
    // "<span>: Texas Army National Guard, and I kept radios up", "<span> (Texas
    // Army National Guard) taught me patience". Like every form here it runs
    // only past the FIRST_PERSON gate, so the bare fragment "<span>: Texas Army
    // National Guard." is topical (PERSONA_LINE reads it beside an authored
    // sentence); "From <span>, my favorite CRM vendor shipped …" is not the
    // author's.
    `^(?:(?:[Ff]rom\\s+)?${SERVICE_SPAN[0]}\\s*(?:-|–|—|to|through|until)\\s*${SERVICE_SPAN[1]}|[Bb]etween\\s+${SERVICE_SPAN[0]}\\s+and\\s+${SERVICE_SPAN[1]})\\b(?=,?\\s*${AUTHOR_I}|\\s*(?:[:—–(]|$))`,
    `\\bI\\s+(?:spent|served)\\s+(?:from\\s+)?${SERVICE_SPAN[0]}\\s*(?:-|–|—|to|through|until)\\s*${SERVICE_SPAN[1]}\\b`,
  ].join('|'),
  'u'
)
// The persona's service line as a fragment of its facts (title, unit, MOS,
// span): "IT Specialist, Texas Army National Guard, <span>.", "<span>: Texas
// Army National Guard, IT Specialist." With no author anywhere in the head it
// names no one (D-01(b) needs the first person); beside a sentence of the
// author's ("… I keep that line on my résumé") it is the author's résumé line.
const PERSONA_PIECE = `(?:${IT_SPECIALIST}(?:\\s*\\(25B\\))?|(?:the\\s+)?${PERSONA_SERVICE_UNIT}|25B|${SERVICE_SPAN[0]}\\s*(?:-|–|—|to|through|until)\\s*${SERVICE_SPAN[1]})`
const PERSONA_LINE = new RegExp(
  `^(?:[Ff]rom\\s+)?${PERSONA_PIECE}(?:\\s*[,;:—–(]\\s*(?:[Ff]rom\\s+)?${PERSONA_PIECE}\\)?){1,3}[\\s.)]*$`,
  'u'
)
// The author's own service verb before the unit: "I served in the Army", "I
// spent <n> years in the Texas Army National Guard", "I was in the military",
// "I learned discipline in the Army", "I served two tours with the Guard", "I
// joined the U.S. Army", "I enlisted in …", "I came up through the Army", "I
// retired from the Guard", "I came to RevOps straight from the Army", "I swore
// in at eighteen and spent <n> years in the Guard", "I was deployed overseas
// for a year with the Guard". The words between the verb
// and the unit hold no relative clause, no "from <person>" ("I worked with a
// VP who served … in the Army", "I learned this trick from a sergeant in the
// Guard"; "with a recruiter in the Guard" is not refused, a known gap),
// no "that" (so "I learned that in the Guard" is missed), no description ("I started reading about how planning works in
// the military") and no visit ("I spent a week with the Guard learning …"). "I
// interviewed a candidate who retired from the military" is the candidate's.
const RANK =
  '(?:sergeant|sarge|officer|recruiter|colonel|captain|commander|lieutenant|major|general|corporal|private|chaplain|instructor|veteran|vet|VP)'
const OWN_GAP = `(?:(?!\\b(?:who|whose|whom|which|that|about|how|why|what|whether|afternoon|morning|evening|day|days|week|weeks|weekend|hour|hours)\\b|\\bfrom\\s+(?:an?|the|this|that|one|some|my|our)\\s+(?:[\\p{L}-]+\\s+)?(?:${PEOPLE}|${RANK})\\b)[^,.!?;:]){0,50}?`
const AUTHOR_UNIT = new RegExp(
  `${AUTHOR_I}(?:\\s+(?:have|had|also|first|then|later|once|proudly|already|previously|originally|briefly))?(?:\\s+(?:was|were|got)\\s+(?:deployed|stationed|mobilized)\\b${OWN_GAP}\\s+(?:with|in)|\\s+(?:served|learned|trained|spent|worked|started|stationed|did|swore)\\b${OWN_GAP}\\s+in|\\s+(?:served|deployed|spent|did)\\b${OWN_GAP}\\s+with|\\s+(?:was|were|been)\\s+(?:in|with)|\\s+(?:joined|left|enlisted\\s+in|came\\s+up\\s+through|(?:came|got)\\s+out\\s+of|(?:separated|retired|transitioned|switched|moved(?:\\s+over)?)\\s+from|transitioned\\s+out\\s+of|came\\s+(?:to\\s+[^,.!?;:]{1,30}?\\s+)?(?:straight\\s+)?from))\\s+${UNIT_NP}`,
  'u'
)
// A fronted unit before the author: "After the Army, I …", "In the Guard I
// learned …", "Coming out of the Army, I landed …", "Since leaving the Army in
// <year>, I've …", "Having served in the military, I …". "In the military,
// logistics …" (no author) stays.
const FRONTED_UNIT = new RegExp(
  `^(?:[Ii]n|[Aa]fter|[Bb]efore|[Dd]uring|[Ss]ince|[Ll]eaving|(?:[Aa]fter|[Ss]ince|[Ee]ver\\s+since)\\s+leaving|(?:[Cc]oming|[Gg]etting)\\s+out\\s+of|[Oo]ut\\s+of|[Hh]aving\\s+(?:served|been|worked|trained)\\s+(?:in|with))\\s+${UNIT_NP}(?:[^,.!?;:]{0,30},)?\\s*${AUTHOR_I}`,
  'u'
)
// A deployment in the military sense, the author's ("my deployment", "I
// deployed overseas", "I did two deployments"; a combat or military one is in
// MILITARY_SERVICE; "When my unit deployed to Iraq, I …", "I deployed with my
// unit", "Between deployments, I …"; "I was deployed once/twice" only bare or
// with a military destination: "I got deployed once to a customer site" is a
// work trip, and "deployed with my unit tests" is a release), and only as a
// deployment, not a modifier ("my deployment checklist", "my deployment plan"
// are software), in a sentence with no system in it: "My deployment to
// production failed …", "After my deployment, the validation rule started
// blocking …", "Before my last deployment, I froze every field change", "My
// deployment took four hours because the permission sets did not migrate",
// "I did two deployments, and both broke lead assignment" are releases.
const DEPLOYMENT = new RegExp(
  `(?:\\b[Mm]y\\s+(?:(?:overseas|first|second|last|only|year-long)\\s+)?deployments?|\\b[Mm]y\\s+(?:unit|battalion|platoon|squad|brigade)\\s+(?:was\\s+|got\\s+)?(?:deployed|mobilized)|\\bdeployed\\s+with\\s+my\\s+(?:unit|battalion|platoon|squad|brigade)(?!\\s+(?:tests?|testing|test\\s+suites?|coverage)\\b)|${AUTHOR_I}\\s+(?:did|completed|served)\\s+(?:an?|one|${COUNT_WORDS})\\s+(?:overseas\\s+)?deployments?|${AUTHOR_I}\\s+(?:was\\s+|got\\s+)?deployed\\s+(?:overseas|abroad))(?=\\s*(?:[,;:.!?—–…)]|$)|\\s+(?:to|in|into|overseas|abroad|with|taught|showed|gave|made|shaped|changed|was|lasted|ended|took|is|as|and|I|we|my)\\b)|${AUTHOR_I}\\s+(?:was\\s+|got\\s+)?deployed\\s+(?:once|twice|(?:${COUNT_WORDS})\\s+times)(?=${PHRASE_END}|\\s+(?:overseas|abroad|with\\s+(?:the|my)\\s+(?:${SERVICE_UNIT}|unit|battalion|platoon|squad|brigade)|to\\s+(?:Iraq|Afghanistan|Kuwait|the\\s+Middle\\s+East|combat|a\\s+war\\s+zone))\\b)|^(?:In\\s+)?[Bb]etween\\s+(?:my\\s+)?deployments\\s*,?\\s+${AUTHOR_I}`,
  'u'
)
// The author's unit in a sentence about service ("My unit in the Guard ran on
// checklists", "I taught soldiers in my unit", "After my unit came home from
// Iraq, I …"), not "my unit tests", "my unit economics", "my business unit".
const MY_UNIT =
  /\b[Mm]y\s+(?:old\s+|former\s+)?(?:unit|battalion|platoon|squad|brigade|regiment)\b(?!\s+(?:tests?|testing|test\s+suites?|coverage|economics|prices?|pricing|costs?|sales|volumes?|of)\b)/u
const SERVICE_CONTEXT =
  /\b(?:Army|Guard|[Mm]ilitary|Iraq|Afghanistan|Kuwait|[Ss]oldiers?|[Tt]roops|[Dd]eploy(?:ed|ing|ments?)|[Mm]obilized|tours?|convoys?|[Ss]ergeant|25B|Bravo|downrange|overseas|[Ee]nlisted|[Vv]eterans?)\b/u
// "My MOS was 25B", "In the Guard my MOS was IT Specialist", "I trained for my
// MOS at eighteen, and the Army's IT course …": "my MOS" counts only when a
// military word (MOS_CONTEXT) is anywhere in the sentence, so "my MOS
// dashboard" (months of supply) stays topical unless the sentence also says
// IT, Army or Guard (a known gap).
const MY_MOS = /\b[Mm]y\s+(?:(?:old|first|military|Army|Guard)\s+)?MOS\b/u
const MOS_CONTEXT =
  /\b(?:25B|Bravo|Army|Guard|[Mm]ilitary|[Ss]ignal|IT|Information\s+Technology|[Ss]oldiers?|[Ee]nlist(?:ed|ing)?|[Dd]eploy(?:ed|ment))\b/u
const SYSTEM =
  /\b(?:production|prod|sandbox(?:es)?|[Ff]lows?|CPQ|Salesforce|HubSpot|CRM|org|instances?|validation\s+rules?|releases?|code|dashboards?|models?|cadences?|routing|scoring|feature\s+flags?|apps?|integrations?|rollback|froze|freez(?:e|es|ing)|(?:field|schema|config(?:uration)?)\s+changes?|approvals?|permission\s+sets?|profiles?|data\s+loader|metadata|migrat(?:e|ed|es|ing|ion|ions)|assignment(?:\s+rules?)?|workflows?|automations?|packages?|change\s?sets?|users?|tickets?|rollouts?|staging|go-live|went\s+live)\b/u
// A soldier who is the author: "as a soldier", "I was a (signal) soldier",
// "Being a Guard soldier for <n> years taught me …", "the lens of a
// soldier", "I still think like a soldier", "Old soldiers like me", "Once a
// soldier, …", a résumé list ("soldier, sales ops lead, analyst"), or a
// soldier's lesson the author carried ("Soldiers learn early that …; I carried
// that into RevOps"). Similes and idioms about others stay: "the way a
// soldier treats a weapons check", "like a soldier coaches a squad", "Reps
// soldier on", "as soldiers holding a line", "I'm no soldier", "a toy
// soldier", "Being a good soldier, I filled out the form".
const SOLDIER_SELF = new RegExp(
  [
    "\\b(?:I\\s+was|I['’]m|I\\s+am|I(?:['’]ve|\\s+have)\\s+been|[Aa]s|[Bb]eing)\\s+an?\\s+(?:(?!(?:toy|tin|good|loyal|better)\\b)[\\p{L}-]+\\s+){0,2}?soldier\\b(?!\\s+(?:would|might|does|did|treats|runs|prepares)\\b)",
    '\\blens\\s+of\\s+an?\\s+(?:former\\s+)?soldier\\b',
    `${AUTHOR_I}\\s+(?:still\\s+|always\\s+)?(?:think|thought)\\s+like\\s+an?\\s+soldier\\b`,
    '\\b[Ss]oldiers?\\s+like\\s+me\\b',
    '\\b[Oo]nce\\s+a\\s+soldier\\b',
    '\\bsoldier\\s*,\\s*(?:[\\p{L}&/-]+\\s+){0,3}?(?:analyst|lead|consultant|operator|specialist)\\b',
  ].join('|'),
  'u'
)
const SOLDIER = /\b[Ss]oldiers?\b(?!-)/u
const CARRIED_LESSON =
  /\bI\s+(?:carried|brought|took)\s+(?:that|it|this|those\s+\p{L}+)\s+(?:in)?to\b/u
const FIGURATIVE = /\b(?:analogy|metaphor)\b/i
const MY_RECORD =
  /\b[Mm]y\s+(?:résumé|resume|CV|background|past|history|story|career|first\s+(?:job|career))(?![\p{L}\p{N}])/u

// (c) Thryv or HomeVestors in the author's résumé, in a sentence with the
// author in it. "At HomeVestors, I analyze …", "In my work with HomeVestors, I
// track …", "When I was at Thryv, we rebuilt …", "When I joined HomeVestors
// (in <year>), routing was …", "I tracked this cohort for <n> years at
// HomeVestors" and "I spent a week at HomeVestors headquarters" anchor an
// anecdote and stay, and so does the employer in someone else's story ("My
// former company used Thryv", "My last job was at a bank, so HomeVestors data
// was new to me"). A role title, a tenure, "my current/former role at", "I
// worked at", "now as a <role>", a dated join or a move between employers, running a
// function at the employer, or a span at the employer is the résumé; the
// persona's own titles need no employer named.
const EMPLOYER = new RegExp(`\\b${EMPLOYER_NAME}\\b`, 'u')
// "As a Thryv Account Manager once told me" quotes someone else.
const QUOTED = `(?!\\s+(?:(?:once|always|often|recently|later|then|famously|still|first)\\s+)?(?:told|tells|said|says|put|puts|explained|explains|asked|asks|likes|liked|used\\s+to|wrote|writes|reminded|warned|joked|noted)\\b)`
const PERSONA_TITLE =
  '(?:Franchise\\s+Operations\\s+Analyst|Revenue\\s+Operations\\s+Consultant|Channel\\s+Operations\\s+Lead|Sales\\s+Operations\\s+Analyst|Business\\s+Systems\\s+Specialist|Digital\\s+Marketing\\s+Associate)'
const PERSONA_ROLE = new RegExp(
  `\\b(?:[Aa]s|I['’]m|I\\s+am|I\\s+was|I(?:['’]ve|\\s+have)\\s+been|I['’]m\\s+(?:\\p{Lu}\\p{Ll}+\\s+)?\\p{Lu}\\p{Ll}+,|work(?:ed|ing|s)?\\s+as|serv(?:e|ed|es|ing)\\s+as|[Mm]y\\s+(?:current\\s+|present\\s+)?(?:role|job|title|position)(?:\\s+(?:at\\s+${EMPLOYER_PLACE}|these\\s+days|today|now|right\\s+now))?\\s+(?:as|is))\\s+(?:(?:now|currently|also)\\s+)?(?:(?:an?|the)\\s+)?(?:${EMPLOYER_NAME}(?:\\s+of\\s+America)?['’]s?\\s+)?${PERSONA_TITLE}\\b${QUOTED}|^${PERSONA_TITLE}(?:\\s+at\\s+${EMPLOYER_PLACE})?\\s+(?:is|was|has\\s+been)\\s+my\\s+(?:title|role|job)\\b`,
  'u'
)
// A generic title says a role only when the author holds it: "As Head of
// Revenue Operations at Thryv, I …", "I was a Sales Operations Supervisor at
// Thryv", "In my time at Thryv as a Channel Operations Lead". After an object
// noun "as a" names what the object is treated as ("I log each seller as a
// Lead", "I treat each franchise as a Customer Success Manager would").
const ROLE_LEAD = `(?:(?:^|[,;—–]\\s*|\\b(?:[Nn]ow|[Cc]urrently|[Tt]oday|[Aa]lso|[Tt]hen|[Ll]ater|${EMPLOYER_NAME}(?:\\s+of\\s+America)?)\\s+)[Aa]s|\\bI['’]m|\\bI\\s+am|\\bI\\s+was|\\bI(?:['’]ve|\\s+have)\\s+been|\\bwork(?:ed|ing|s)?\\s+as|\\bserv(?:e|ed|es|ing)\\s+as|\\b[Mm]y\\s+(?:role|job|title|position)\\s+(?:as|is))\\s+(?:(?:now|currently|also)\\s+)?(?:(?:an?|the)\\s+)?`
const EMPLOYER_ROLE = new RegExp(
  `${ROLE_LEAD}(?:(?:\\p{Lu}[\\p{L}-]*\\s+){0,4}?(?:Analyst|Consultant|Specialist|Manager|Director|Coordinator|Administrator|Lead|Associate|Engineer|Architect|Strategist|Representative|Supervisor|Officer)\\b|Head\\s+of\\s+\\p{Lu}[\\p{L}-]*)${QUOTED}`,
  'u'
)
const PAST_ROLE = '(?:current|former|previous|prior|old|last|present|first)'
const RESUME_ROLE = `(?:${ROLE_NOUN}|lead|head|rep|representative|associate|coordinator|supervisor|officer|SDR|BDR|AE)s?(?=${PHRASE_END}|\\s+(?:at|for|with|in|on|of|I|and|my|since|until|from)\\b)`
const RESUME_FRAME = new RegExp(
  [
    // "my current role at HomeVestors", "my former employer, Thryv", "my
    // previous job was at Thryv", "my first job out of the Army was at Thryv"
    `\\b[Mm]y\\s+${PAST_ROLE}\\s+(?:role|job|position|employer|company|title|gig)(?:\\s+(?:out\\s+of|after)\\s+(?:the\\s+)?[\\p{L}-]+)?(?:\\s+(?:as\\s+an?|running|leading|managing|doing|in|on)\\s+[^,.!?;:]{1,40}?)?\\s*(?:,\\s*|\\s+(?:(?:is|was)\\s+(?:(?:at|with)\\s+)?|at\\s+|with\\s+)(?:the\\s+)?)${EMPLOYER_NAME}`,
    `\\b[Mm]y\\s+(?:path|road|route|journey|career)\\b[^.!?;:]{0,60}?\\b${YEARS}\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_PLACE}`,
    `\\b${EMPLOYER_NAME}(?:\\s+of\\s+America)?(?:\\s*,\\s*my\\s+${PAST_ROLE}\\s+(?:employer|company)|\\s+(?:is|was|has\\s+been)\\s+my\\s+(?:${PAST_ROLE}\\s+)?(?:employer|company|workplace|home|job))\\b`,
    `\\b[Mm]y\\s+(?:${PAST_ROLE}\\s+)?employer\\s+(?:is|was)\\s+${EMPLOYER_NAME}`,
    `\\b[Mm]y\\s+(?:role|job|position|tenure|stint|career)\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_NAME}`,
    `\\b[Mm]y\\s+${EMPLOYER_NAME}\\s+(?:tenure|career|years|stint|run|role|job|title|position)\\b`,
    // "Now, as a former Thryv sales operations lead, I …", "Currently, as an
    // analyst at HomeVestors, …": the article leads a role that ends its noun
    // phrase; "Today as a rule", "now as a market cools", "Currently as a
    // test" are not roles.
    `\\b(?:[Nn]ow|[Cc]urrently|[Tt]oday|[Tt]hese\\s+days),?\\s+(?:I\\s+)?(?:work(?:ing)?\\s+)?as\\s+(?:an?|the)\\s+(?:[\\p{L}&/'’-]+\\s+){0,4}?${RESUME_ROLE}`,
    // "Today my job is franchise operations analysis at HomeVestors"
    `\\b[Mm]y\\s+(?:(?:current|day|present)\\s+)?(?:job|role|work|title|position)\\s+(?:today\\s+|now\\s+)?(?:is|was)\\s+(?:[\\p{L}&/'’-]+\\s+){0,5}?(?:at|with|for)\\s+${EMPLOYER_PLACE}`,
    `\\bI\\s+(?:currently\\s+|now\\s+|still\\s+)?work\\s+(?:at|for)\\s+${EMPLOYER_NAME}\\b`,
    `${AUTHOR_I}(?:\\s+(?:have|had|also|once|previously|still|currently|first))?\\s+(?:worked|served)\\s+(?:[\\p{L}-]+\\s+){0,3}?(?:at|for)\\s+${EMPLOYER_PLACE}`,
    `${AUTHOR_I}(?:\\s+(?:have|had))?\\s+(?:also\\s+)?been\\s+(?:at\\s+${EMPLOYER_PLACE}|${EMPLOYER_WITH})`,
    `${AUTHOR_I}(?:\\s+(?:have|had))?\\s+spent\\s+(?:(?:(?:most|much|all|part)\\s+of\\s+)?my\\s+(?:[\\p{L}-]+\\s+){0,2}?(?:career|twenties|thirties|years)|time|(?:several|many)\\s+years)\\s+(?:at|with)\\s+${EMPLOYER_PLACE}`,
    `(?<![Ww]hen\\s)${AUTHOR_I}\\s+(?:joined|left|started\\s+at|began\\s+at)\\s+${EMPLOYER_NAME}(?:\\s+of\\s+America)?\\s+in\\s+(?:\\p{Lu}\\p{Ll}+\\s+)?(?:19|20)\\d\\d\\b`,
    `${AUTHOR_I}\\s+(?:joined|left)\\s+${EMPLOYER_PLACE}[^,.!?;:]{0,30}?\\b(?:after|following)\\s+${QUALIFIER}${YEARS}`,
    `^${QUALIFIER}${YEARS}\\s+ago,?\\s+I\\s+(?:joined|left|started\\s+at|began\\s+at)\\s+${EMPLOYER_NAME}`,
    `\\b(?:[Bb]efore|[Aa]fter)\\s+(?:joining|leaving)\\s+${EMPLOYER_NAME}\\b`,
    `\\b${EMPLOYER_NAME}\\s+(?:was|has\\s+been|is)\\s+where\\s+I\\s+(?:work|worked|spent|started|began|built|made|grew)\\b`,
    `\\b${EMPLOYER_NAME}(?:\\s+of\\s+America)?\\s+(?:employed|employs|hired|promoted|recruited|pays|paid)\\s+me\\b`,
    // "Today I work on franchise operations at HomeVestors", "I'm now on the
    // franchise operations team at HomeVestors", "I was Thryv’s sales
    // operations lead", "I moved from Thryv to HomeVestors" (Thryv is also a
    // product: "I moved from Thryv to HubSpot" is a tool), "After Thryv, I joined
    // HomeVestors …", "At Thryv, where I ran sales ops, …"
    `\\b(?:[Nn]ow|[Cc]urrently|[Tt]oday|[Tt]hese\\s+days),?\\s+I\\s+work\\s+(?:(?:on|in)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?${FIELD}\\s+(?:team\\s+)?)?(?:at|for)\\s+${EMPLOYER_PLACE}`,
    `${AUTHOR_I}(?:\\s+(?:am|was|have\\s+been|had\\s+been))?\\s+(?:now\\s+|currently\\s+|still\\s+)?(?:on|part\\s+of)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,3}?(?:team|department|staff|function)\\s+(?:at|for|with)\\s+${EMPLOYER_PLACE}`,
    `${AUTHOR_I}(?:\\s+(?:was|am|have\\s+been|had\\s+been))?\\s+${EMPLOYER_NAME}(?:\\s+of\\s+America)?['’]s?\\s+(?:[\\p{L}&/-]+\\s+){0,3}?(?:${ROLE_NOUN}|lead|head|rep|representative|coordinator|associate|supervisor)\\b`,
    `${AUTHOR_I}(?:\\s+(?:have|had))?\\s+(?:moved|went|switched|jumped|came|transitioned)\\s+(?:over\\s+)?from\\s+${EMPLOYER_PLACE}\\s+to\\s+(?:${EMPLOYER_NAME}|an?\\s+(?:new\\s+)?(?:role|job|position|company|startup|team)\\b)`,
    `^(?:[Aa]fter|[Bb]efore|[Ff]ollowing)\\s+${EMPLOYER_PLACE},?\\s+I\\s+(?:joined|moved\\s+to|went\\s+to|landed\\s+at|started\\s+at|signed\\s+on\\s+with)\\b`,
    `\\b(?:[Aa]t|[Ff]or)\\s+${EMPLOYER_PLACE},?\\s+where\\s+I\\s+(?:ran|run|led|managed|headed|owned)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:operations|ops|RevOps|enablement|analytics|systems)\\b`,
    // A résumé line: "My résumé reads Army, Thryv, HomeVestors", "Thryv,
    // <year> to <year>: that's where I …", "Thryv, <n> years, sales
    // operations: that's my background".
    `\\b[Mm]y\\s+(?:résumé|resume|CV|work\\s+history)(?![\\p{L}\\p{N}])[^.!?;:]{0,40}?\\b${EMPLOYER_NAME}`,
    `^${EMPLOYER_PLACE}\\s*[,:—–(]\\s*(?:(?:19|20)\\d\\d\\s*(?:-|–|—|to|through|until)\\s*(?:(?:19|20)\\d\\d|now|today|present)|${QUALIFIER}${YEARS})`,
    `\\bI\\s+(?:ran|run|led|managed|headed|owned)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:operations|ops|RevOps|enablement|analytics|systems)\\b(?:\\s+(?:team|function|org|department))?\\s+(?:at|for)\\s+${EMPLOYER_PLACE}`,
    `${AUTHOR_I}\\s+(?:was|worked|stayed|served)\\s+(?:at|with|for)\\s+${EMPLOYER_PLACE}\\s+(?:from|between|since)\\s+(?:19|20)\\d\\d\\b`,
    `${AUTHOR_I}\\s+(?:spent|worked|was|served)\\s+(?:from\\s+)?(?:19|20)\\d\\d\\s*(?:-|–|—|to|through|until)\\s*(?:(?:19|20)\\d\\d|now|today)\\s+(?:at|with|for)\\s+${EMPLOYER_PLACE}`,
    `\\b(?:(?:got|had)\\s+my\\s+start|(?:started|began)\\s+my\\s+career|[Mm]y\\s+career\\s+(?:started|began))\\s+(?:[^,.!?;:]{0,30}?\\s+)?(?:at|with)\\s+${EMPLOYER_PLACE}`,
  ].join('|'),
  'u'
)
// A tenure beside the employer, tied to the author: "I was at Thryv for <n>
// years", "I spent <n> years at Thryv", "…, and I stayed <n> years", "At
// Thryv, where I spent <n> years, …", "At Thryv I was in sales operations for
// <n> years", "My time at Thryv, <n> years in sales operations, …", "I joined
// HomeVestors … after <n> years at Thryv", "For the better part of <n> years,
// I ran sales operations at Thryv" (a career-length count and a career verb:
// "For <n> years, I tracked HomeVestors lead cohorts" and "For <n> years,
// Thryv has published …" stay), and years at the employer opening the
// sentence ("<n> years at Thryv and a stint at HomeVestors have shaped how I
// …"). Someone else's years stay: "My biggest client spent <n> years with
// Thryv", "I worked with a Thryv rep for <n> years", "I tracked this cohort
// for <n> years at HomeVestors".
const EMPLOYER_TENURE = new RegExp(
  [
    `${AUTHOR_I}(?:\\s+(?:have|had))?\\s+(?:also\\s+)?(?:(?:spent|worked|served|been|was|stayed)\\s+(?:at|with|for)\\s+(?:the\\s+)?${EMPLOYER_PLACE}\\s+for\\s+${QUALIFIER}${YEARS}|(?:spent|worked|served|stayed|logged|put\\s+in|gave)\\s+${QUALIFIER}${YEARS}\\s+(?:at|with|to)\\s+(?:the\\s+)?${EMPLOYER_PLACE}|stayed\\s+(?:for\\s+)?${QUALIFIER}${YEARS}|(?:gave|devoted|dedicated)\\s+${EMPLOYER_PLACE}\\s+${QUALIFIER}${YEARS})`,
    `\\bwhere\\s+I(?:\\s+(?:have|had))?\\s+(?:spent|worked|served)\\s+(?:for\\s+)?${QUALIFIER}${YEARS}`,
    `^(?:[Ff]or|[Oo]ver|[Aa]fter|[Ii]n|[Dd]uring|[Ww]ith)\\s+${QUALIFIER}(?:(?:first|last|past)\\s+)?${LONG_YEARS}\\s*,?\\s*${AUTHOR_I}(?:\\s+(?:have|had))?\\s+(?:worked|ran|run|led|managed|was|served|spent|built|owned|headed|been)\\b`,
    `^(?:(?:[Mm]y|[Tt]hose|[Tt]hese)\\s+)?${QUALIFIER}(?:${COUNT}[\\s-]+years?|${LONG_UNIT})\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_PLACE}`,
    `${AUTHOR_I}\\s+(?:joined|came\\s+to|moved\\s+to|landed\\s+at|went\\s+to)\\b[^.!?;:]{0,80}?\\b(?:after|following)\\s+${QUALIFIER}${YEARS}\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_PLACE}`,
    `^(?:[Aa]t|[Ww]ith)\\s+${EMPLOYER_PLACE},?\\s+I\\s+(?:was|worked|served|spent|ran|led|managed|stayed)\\b[^,.!?;:]{0,60}?\\bfor\\s+${QUALIFIER}${YEARS}`,
    `\\b[Mm]y\\s+time\\s+(?:at|with)\\s+${EMPLOYER_PLACE}[^.!?;:]{0,40}?\\b${YEARS}`,
  ].join('|'),
  'u'
)

/**
 * True when the text is empty or any sentence that starts in its first 400
 * characters is the author-bio or career-summary boilerplate (D-21).
 */
export function isBioBoilerplate(text: string | null | undefined): boolean {
  const trimmed = (text ?? '').trim()
  if (trimmed === '') return true
  let rest = trimmed.replace(WHITESPACE_RUN, ' ').slice(0, BOILERPLATE_SCAN_LENGTH)
  let previous = ''
  let personaLine = false
  let authored = false
  for (;;) {
    rest = rest.replace(LEADING_MARKUP, '')
    if (rest === '') return false
    const raw = firstSentence(rest)
    const sentence = recase(raw)
    if (isBioSentence(sentence)) return true
    if (PRONOUN_TENURE.test(sentence) && CAREER_ANTECEDENT.test(previous)) return true
    const line = PERSONA_LINE.test(sentence)
    const author = FIRST_PERSON.test(sentence)
    if ((line && authored) || (author && personaLine)) return true
    personaLine ||= line
    authored ||= author
    previous = sentence
    rest = rest.slice(raw.length)
  }
}

/** One sentence of the head: the author's tenure (a), service (b) or résumé (c). */
function isBioSentence(sentence: string): boolean {
  if (CAREER_FORMS.some((form) => form.test(sentence))) return true
  if (OTHER_SUBJECT.test(sentence)) return OWN_SERVICE.test(sentence)
  if (PERSONA_UNIT.test(sentence.slice(0, BIO_MENTION_SCAN))) return true
  if (!FIRST_PERSON.test(sentence)) return false
  return namesMilitaryService(sentence) || framesEmployer(sentence)
}

/** Sentence case for a sentence with no case signal; any other sentence is returned as is. */
function recase(sentence: string): string {
  if (!hasNoCaseSignal(sentence)) return sentence
  return sentence
    .toLowerCase()
    .replace(PROPER_NAMES, (name) => PROPER_SPELLING[name.replace(/\s+/g, ' ')] ?? name)
    .replace(PRONOUN_I, 'I')
    .replace(FIRST_LETTER, (_, lead: string, letter: string) => lead + letter.toUpperCase())
}

/**
 * Single-case text (the pronoun and alphanumeric tokens aside), or title case:
 * three or more words of two letters or more, none starting lower case.
 */
function hasNoCaseSignal(sentence: string): boolean {
  const cased = sentence.replace(CASELESS, ' ')
  if (!HAS_LOWER.test(cased) || !HAS_UPPER.test(cased)) return true
  const words = cased.match(WORDS) ?? []
  return words.length >= 3 && words.every((word) => !LOWER_INITIAL.test(word))
}

function namesMilitaryService(sentence: string): boolean {
  if (
    MILITARY_SERVICE.test(sentence) ||
    AUTHOR_UNIT.test(sentence) ||
    FRONTED_UNIT.test(sentence)
  ) {
    return true
  }
  if (MY_MOS.test(sentence) && MOS_CONTEXT.test(sentence)) return true
  const unitServed = MY_UNIT.test(sentence) && SERVICE_CONTEXT.test(sentence)
  if ((DEPLOYMENT.test(sentence) || unitServed) && !SYSTEM.test(sentence)) return true
  if (!SOLDIER.test(sentence) || FIGURATIVE.test(sentence)) return false
  return SOLDIER_SELF.test(sentence) || MY_RECORD.test(sentence) || CARRIED_LESSON.test(sentence)
}

function framesEmployer(sentence: string): boolean {
  if (PERSONA_ROLE.test(sentence)) return true
  if (!EMPLOYER.test(sentence)) return false
  return (
    EMPLOYER_ROLE.test(sentence) || RESUME_FRAME.test(sentence) || EMPLOYER_TENURE.test(sentence)
  )
}
