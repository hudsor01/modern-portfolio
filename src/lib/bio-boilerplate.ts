/**
 * Author-bio detector used by the excerpt and meta resolvers
 * (`blog-excerpt.ts`), which hand it plain, entity-decoded text. Imports only
 * the import-free `sentence-boundary.ts`.
 *
 * A text is bio when its first sentence claims the author's own career tenure
 * (a), the author's own military background (b), or puts Thryv or HomeVestors
 * in a résumé frame (c). Other people's service, metaphors and idioms,
 * software deployments, market or trend statements and an employer that only
 * anchors an anecdote stay topical.
 */
import { firstSentence } from './sentence-boundary'

const BOILERPLATE_SCAN_LENGTH = 400
const BIO_MENTION_SCAN = 160
const BIO_OPENER =
  /^I (?:[Ss]pent|[Ss]erved|[Ww]orked)\b.{0,80}\b(?:Army National Guard|National Guard|Iraq)\b(?!\s+\p{Lu}\p{Ll})/u
const BIO_MENTION = /Texas Army National Guard|deployment to Iraq/i
// The career summary the pipeline also opens with: a first sentence whose
// subject is the author, stating a career tenure ("I've spent <n> years at
// <employer>", "I have worked in RevOps for <n> years", "When I was at
// <employer>, I managed … for <n> years"). The author must open the sentence:
// "Most teams I work with have run it for <n> years", "For <n> years I
// believed…", "Type I errors…" and "I/O limits…" are topical, not a bio. Only
// the first (abbreviation-aware) sentence counts, so a tenure aside later in a
// real paragraph is kept. "worked with" counts only with the employer itself
// ("I worked with a Thryv rep for <n> years" is someone else's tenure), and
// years at the employer's customer ("I spent <n> years at Thryv’s biggest
// customer") are not at the employer. The opener's unit is not an
// organisation named after it ("the National Guard Bureau").
const CAREER_SUBJECT =
  /^(?:When I was (?:at|with) [^!?]{1,60}?,?\s+)?I(?:['’]ve|\s+have)?\s+(?:spent|worked(?!\s+with\s+(?!(?:Thryv|HomeVestors)\s+(?:for|since)\b))|been|managed|led|served)\b/i
const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty'
const TENURE_COUNT = `(?:\\d+(?:\\+|-plus)?|(?:${NUMBER_WORDS})(?:-plus)?)\\s+years`
// The long tenure unit ("a …", "two …", "my …", "the last …"), one constant
// shared by every tenure pattern: years-single-source.test.ts allow-lists
// exactly one occurrence of the word in this file.
const LONG_UNIT = '(?:[Aa]|[Tt]wo|[Mm]y|[Tt]he\\s+(?:last|past))\\s+decades?'
const TENURE = new RegExp(
  `\\b(?:spent|for|over|across)\\s+(?:(?:nearly|almost|about|roughly|close to|more than|over|well over)\\s+)?(?:the\\s+(?:last|past|better part of(?: the)?)\\s+)?(?:${TENURE_COUNT}|${LONG_UNIT})\\b(?!\\s+(?:at|with)\\s+(?:Thryv|HomeVestors)['’])`,
  'i'
)
// Leading non-letters and non-digits (quotes, dashes, leftover markers) and any
// entity left after the resolvers' single decode (`&amp;nbsp;` decodes to the
// literal `&nbsp;`), dropped before the opener test so they cannot hide it. A
// leading digit is kept: "<n>+ years in revenue operations taught me …" is a
// count the tenure forms read.
const LEADING_MARKUP = /^(?:&(?:#\d+|#x[\da-f]+|[a-z]+);|[^\p{L}\p{N}])+/iu

// Single-case text ("I HAVE OVER …", "i have over …") carries no case signal,
// and the forms below are case-sensitive. It is re-cased before the tests:
// lower case, a capital at each sentence start, the pronoun I, and the names
// the forms key on.
const HAS_LOWER = /\p{Ll}/u
const HAS_UPPER = /\p{Lu}/u
const SENTENCE_START = /(^|[.!?]\s+)(\p{Ll})/gu
const PRONOUN_I =
  /(?<![\p{L}\p{N}'’/-])i(?=['’](?:m|ve|d|ll)(?![\p{L}\p{N}])|(?![\p{L}\p{N}'’/-]))/gu
const PROPER_NAMES = /\b(?:thryv|homevestors|army|national guard|iraq)\b/g
const PROPER_SPELLING: Record<string, string> = {
  thryv: 'Thryv',
  homevestors: 'HomeVestors',
  army: 'Army',
  'national guard': 'National Guard',
  iraq: 'Iraq',
}

// The forms below read only the first sentence of the head. They are
// case-sensitive (with `iu`, \p{Lu} also matches lower case), so a word that
// can open the sentence spells both cases. Each is anchored at the sentence
// start or led by a literal word; every gap is bounded ({0,n}) or a run of one
// character class the next token cannot start with, so a test costs at most a
// bounded amount of work per start position: linear in the sentence.

// Counts: any count ("<n>", "<n>+", "<n>-plus", a number word), and a
// career-length count (five and up, or "+"/"-plus") for forms that name no
// field, where only the length says it is a career.
const COUNT_WORDS = NUMBER_WORDS.replace(/\b[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`)
const LONG_COUNT_WORDS = COUNT_WORDS.slice(COUNT_WORDS.indexOf('[Ff]ive'))
const COUNT = `(?:\\d+(?:\\+|-plus)?|(?:${COUNT_WORDS})(?:-plus)?)`
const LONG_COUNT = `(?:\\d+(?:\\+|-plus)|[5-9]|\\d\\d|(?:${LONG_COUNT_WORDS})(?:-plus)?|(?:${COUNT_WORDS})-plus)`
const YEARS = `(?:${COUNT}[\\s-]+years?|${LONG_UNIT}(?:-plus)?)\\b`
const LONG_YEARS = `(?:${LONG_COUNT}[\\s-]+years|${LONG_UNIT}(?:-plus)?)\\b`
const QUALIFIER =
  '(?:(?:[Nn]early|[Aa]lmost|[Aa]bout|[Rr]oughly|[Aa]round|[Cc]lose\\s+to|[Mm]ore\\s+than|[Oo]ver|[Ww]ell\\s+over|[Jj]ust\\s+over|[Aa]t\\s+least|[Ss]ome)\\s+)?(?:[Tt]he\\s+(?:last|past|better\\s+part\\s+of|course\\s+of)\\s+)?'

// What follows the count when the years are a career (CAREER_TAIL): "of (…)
// experience", "' experience", "of RevOps work/roles", "in revenue
// operations", "at Thryv", "in the Army", "as a …". Where the years are
// already the author's (AUTHOR_TAIL), a tool ("in Salesforce") or any
// capitalised employer ("at Acme") also counts; in a fronted phrase only with
// a career-length count (FRONTED_WORKPLACE).
const FIELD =
  '(?:[Rr]evenue\\s+[Oo]perations|[Rr]ev\\s?[Oo]ps|[Ss]ales\\s+[Oo]p(?:eration)?s|[Mm]arketing\\s+[Oo]p(?:eration)?s|[Bb]usiness\\s+[Ss]ystems|[Oo]perations|[Ss]ales|[Mm]arketing|[Aa]nalytics|[Cc]onsulting|[Ee]nablement|[Ss]oftware|[Tt]ech(?:nology)?|SaaS|B2B|IT|[Ii]ndustry|[Ff]ield|[Tt]renches|[Bb]usiness)'
const EMPLOYER_NAME = '(?:Thryv|HomeVestors)'
// The employer as a workplace, not as a modifier or possessor: "at Thryv", not
// "Thryv’s biggest customer".
const EMPLOYER_PLACE = `${EMPLOYER_NAME}(?:\\s+of\\s+America)?\\b(?!['’])`
// The Army, including its U.S. forms ("the U.S. Army", "the US Army", "the
// United States Army"), and not an organisation named after it ("the Army
// Corps of Engineers").
const ARMY = '(?:(?:Texas|U\\.\\s?S\\.|US|United\\s+States)\\s+)?Army'
const UNIT = `(?:${ARMY}(?:\\s+National\\s+Guard)?|National\\s+Guard|Guard|military|uniform)`
const CAREER_TAIL = `(?:(?:['’]\\s+|\\s+of\\s+)(?:[\\p{L}&/-]+\\s+){0,6}?(?:experience|expertise|service|consulting)\\b|\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${FIELD}\\s+(?:work|roles?|jobs?)\\b|\\s+(?:in|inside|within|across)\\s+(?:(?:the|this|my)\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:${FIELD}|${UNIT})\\b|\\s+(?:at|with|for|in)\\s+(?:the\\s+)?(?:${EMPLOYER_PLACE}|${UNIT}\\b)|\\s+as\\s+an?\\s)`
const AUTHOR_TAIL = `(?:${CAREER_TAIL}|\\s+in\\s+(?:[\\p{L}&/-]+\\s+){0,2}?(?:Salesforce|CRM)\\b|\\s+(?:at|with|for)\\s+\\p{Lu})`

// The author as a word: I, I'm, I've, I'd, I'll (AUTHOR_I), plus me, my,
// myself, mine (FIRST_PERSON). Not the numeral of "Type I" or "World War I",
// the I of "I/O" or "I-9", or a letter inside a word ("AI", "CI/CD").
const NOT_NUMERAL =
  '(?<!\\b(?:Type|Phase|Tier|Stage|Level|Class|Part|War|Title|Series|Chapter|Section)\\s)'
const AUTHOR_I = `(?<![\\p{L}\\p{N}'’/-])${NOT_NUMERAL}I(?:['’](?:m|ve|d|ll))?(?![\\p{L}\\p{N}'’/-])`
const FIRST_PERSON = new RegExp(`${AUTHOR_I}|\\b[Mm](?:e|y|yself|ine)\\b`, 'u')

// (a) The author's career tenure, in any form.
// "I have over <n>+ years in revenue operations", "I've got/had …", "I bring …
// of experience", "I've had <n> years to …", "I've got over … of RevOps behind
// me". With no field named, only a career-length count: "I have <n> years of
// pipeline data" is not a career.
const HAS_YEARS = new RegExp(
  `^I(?:\\s+(?:have|had|bring|hold|carry)|['’](?:ve|d))(?:\\s+(?:got|had))?\\s+${QUALIFIER}(?:${YEARS}(?:${AUTHOR_TAIL}|\\s+(?:under\\s+my\\s+belt|behind\\s+me)\\b|\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${FIELD}(?:\\s+(?:work|experience))?(?=\\s+(?:behind|under)\\b|\\s*[,;:.!?—–…]|\\s*$))|${LONG_YEARS}(?:\\s*(?:[,;:.!?—–…]|$)|\\s+(?:and|to)\\b))`,
  'u'
)
// "I'm a <n>-year RevOps veteran" (career-length count), "I'm a RevOps leader
// with <n> years in …".
const SELF_YEARS = new RegExp(
  `^I(?:['’]m|\\s+am)\\s+an?\\s+(?:${LONG_COUNT}[\\s-]+year\\b|[^,.!?;:]{0,60}?\\bwith\\s+${QUALIFIER}${YEARS}${AUTHOR_TAIL})`,
  'u'
)
// "As someone who has spent <n> years in RevOps, I …", "As a <n>-year
// veteran, I …" (a career-length count: "As a <n>-year customer, I …" with a
// small count is not a career).
const AS_SOMEONE = new RegExp(
  `^(?:As|Being)\\s+(?:an?\\s+[^,.!?]{0,60}?\\b${LONG_COUNT}|someone\\s+who(?:['’]s|\\s+has)\\s+(?:spent|worked|been)\\s+[^,.!?]{0,60}?\\b${COUNT})[\\s-]+years?\\b[^,.!?]{0,80},\\s*${AUTHOR_I}`,
  'u'
)
// "<n> years in revenue operations taught me …", "<n> years at Thryv showed
// me …", "<n> years of RevOps work taught me …", and with a career-length count
// an activity ("<n> years of fixing CRMs taught me …", "More than … of
// building revenue systems has taught me …"). "… shaped how I …" counts too.
const YEARS_TAUGHT_ME = new RegExp(
  `^${QUALIFIER}(?:${YEARS}(?:${AUTHOR_TAIL}|\\s+of\\s+(?:[\\p{L}&/-]+\\s+){0,6}?work\\b)|${LONG_YEARS}\\s+of\\s+\\p{Ll}+ing\\b)[^.!?]{0,80}?\\b(?:taught|showed|gave|convinced|left|shaped|made)\\s+(?:me|how\\s+I)\\b`,
  'u'
)
// A fronted tenure: "With/After/Over/Having spent <n> years in RevOps, I …".
// The years are the author's when the main clause is the author's ("…, I
// …", "…, my …") or impersonal ("After <n>+ years in revenue operations, one
// thing is clear: …", "…, the lesson is simple: …", "…, one pattern repeats:
// …"). A third-party or population subject is a market period, not a career:
// "After <n> years in SaaS, a company’s CRM is …", "Over the last <n> years
// in B2B SaaS, buying committees have grown …", "After <n> years in sales,
// the average rep …".
const MAIN_AUTHOR = `(?:${AUTHOR_I}|[Mm](?:y|e)\\b)`
const MAIN_IMPERSONAL =
  "(?:(?:[Oo]ne|[Tt]he)\\s+(?:(?:big|biggest|main|first|clearest|hardest|only|simple|same|real)\\s+)?(?:thing|lesson|pattern|rule|truth|takeaway|constant|mistake)s?\\b|(?:[Hh]ere|[Tt]here)(?:['’]s|\\s+is)\\b|[Ii]t(?:['’]s|\\s+is)\\s+(?:clear|obvious|simple)\\b)"
const FRONTED_YEARS = new RegExp(
  `^(?:[Ww]ith|[Aa]fter|[Ii]n|[Dd]uring|[Oo]ver|[Aa]cross|[Ff]or|[Ff]rom|[Ff]ollowing|[Hh]aving\\s+(?:spent|worked|served))\\s+(?:(?:my|the|those|these)\\s+)?${QUALIFIER}(?:(?:first|last|past)\\s+)?${YEARS}${CAREER_TAIL}[^,.!?]{0,80},\\s*(?:${MAIN_AUTHOR}|${MAIN_IMPERSONAL})`,
  'u'
)
// The persona's own tenure literals ("<n>+ years in revenue operations",
// "more than <n> years in business systems", "<n> years at Thryv")
// opening the sentence, fronted or bare, whatever the main clause: "<n>+ years
// in revenue operations and business systems. That is how long it took me …".
// A bare count without the "+" ("<n> years in revenue operations will teach
// you one thing") stays a generalisation.
const PERSONA_YEARS =
  /^(?:(?:[Ww]ith|[Aa]fter|[Oo]ver|[Aa]cross|[Ff]or|[Ff]ollowing|[Hh]aving\s+spent)\s+)?(?:(?:(?:[Mm]ore\s+than|[Oo]ver|[Ww]ell\s+over)\s+(?:10|[Tt]en)|(?:10|[Tt]en)(?:\+|-plus))[\s-]+years\s+(?:in|of)\s+(?:[Rr]evenue\s+[Oo]perations|[Rr]ev\s?[Oo]ps|[Bb]usiness\s+[Ss]ystems)\b|(?:8|[Ee]ight)[\s-]+years\s+(?:at|with)\s+Thryv\b)/u
// A career-length fronted tenure at any workplace, with the author's I after
// the comma: "Over <n> years at a SaaS company, I learned …", "After <n> years
// in Salesforce, I've …". A small count ("Over <n> years at Acme, I watched
// …"), no workplace ("Over the last <n> years, I have watched CAC double") or
// a tool ("After <n> years with the same CRM, I finally rebuilt it") is a span
// of time, not a career.
const FRONTED_WORKPLACE = new RegExp(
  `^(?:[Ww]ith|[Aa]fter|[Dd]uring|[Oo]ver|[Aa]cross|[Ff]or|[Ff]ollowing|[Hh]aving\\s+(?:spent|worked|served))\\s+${QUALIFIER}${LONG_YEARS}\\s+(?:(?:at|for|with(?!\\s+(?:the\\s+same|this|that|our|one)\\b))\\s+[^,.!?]{1,80}|in\\s+(?:[\\p{L}&/-]+\\s+){0,2}?(?:Salesforce|CRM)\\b[^,.!?]{0,80}),\\s*${AUTHOR_I}`,
  'u'
)
// Years the author owns: "My <n> years at Thryv taught me …", "In my <n> years
// of consulting, …", "later in my <n> years at Thryv", "my <n>-year career",
// "My career in revenue operations spans <n>+ years", "My background: <n>+
// years in …".
const MY_YEARS = new RegExp(
  `\\b[Mm]y\\s+(?:${QUALIFIER}(?:(?:first|last|past)\\s+)?${YEARS}(?:${AUTHOR_TAIL}|\\s+(?:taught|showed|gave|have|has)\\b|\\s*,)|${COUNT}-year\\s+(?:career|tenure|stint)\\b|(?:career|tenure)\\b[^,.!?;:]{0,80}?\\b${YEARS}|(?:background|experience|résumé|resume|story)\\s*[:—–]\\s*${QUALIFIER}${YEARS})`,
  'u'
)
// A field the author has done for years: "Revenue operations has been my job
// for over <n> years", "For <n>+ years, revenue operations and business
// systems have been my day job".
const MY_JOB = new RegExp(
  `\\b(?:has|have)\\s+been\\s+my\\s+(?:day\\s+)?(?:job|career|work|profession|trade)\\s+for\\s+${QUALIFIER}${YEARS}|^(?:[Ff]or|[Oo]ver)\\s+${QUALIFIER}${YEARS},[^.!?]{0,80}?\\b(?:has|have)\\s+been\\s+my\\s+(?:day\\s+)?(?:job|career|work|profession|trade)\\b`,
  'u'
)
// A present-perfect career that names no field: "I've built pipelines for <n>
// years", "I've been doing this for over …", "…, and I have run RevOps teams
// for over …". The object is up to three words and not a determined noun
// ("I've run this cadence for <n> years" is a practice). Without a field, only
// a career-length count is a career ("I've run it for <n> years" with a small
// count stays).
const NOT_DETERMINER =
  '(?!(?:this|that|these|those|the|our|their|your|his|her|its|one|a|an|my|it|them)\\b)'
const PERFECT_CAREER = new RegExp(
  `(?:^|[,;]\\s+(?:and\\s+|but\\s+)?)I(?:['’]ve|\\s+have)\\s+(?:been\\s+)?${NOT_DETERMINER}\\p{L}+(?:\\s+(?:this|that|it)|(?:\\s+${NOT_DETERMINER}[\\p{L}-]+){0,3}?)\\s+for\\s+${QUALIFIER}${LONG_YEARS}(?:\\s*(?:[,;:.!?—–…]|$)|\\s+(?:and|now)\\b)`,
  'u'
)
// A career since a start year, up to the current one: "I've worked in RevOps
// since <year>", "I've been at HomeVestors since July <year>", "I've been
// building revenue systems (at SaaS companies) since <year>", "Since <year>,
// I've worked in …". A tool, a pronoun or a measurement since a year is a
// practice: "I have used HubSpot since …", "I've tracked it since …", "I've
// measured win rates this way since …".
const START_YEAR = '(?:\\p{Lu}\\p{Ll}+\\s+)?(?:19\\d\\d|20[0-2]\\d)\\b'
const CAREER_OBJECT =
  '(?:[Rr]evenue\\s+(?:[Ss]ystems|[Oo]perations)|[Rr]ev\\s?[Oo]ps|[Ss]ales\\s+[Oo]p(?:eration)?s|[Bb]usiness\\s+[Ss]ystems|pipelines)'
const SINCE_CAREER = new RegExp(
  `^I(?:['’]ve|\\s+have)\\s+(?:been\\s+(?:in|at|with)\\b|(?:been\\s+)?(?:(?:work(?:ed|ing)|serv(?:ed|ing))\\s+(?:in|at|for|as)\\b|\\p{L}+\\s+(?:[\\p{L}&/-]+\\s+){0,2}?${CAREER_OBJECT}\\b))[^,.!?;:]{0,60}?\\bsince\\s+${START_YEAR}|^Since\\s+${START_YEAR},?\\s+I(?:['’]ve|\\s+have)\\s+(?:been|worked)\\s+(?:in|at|with|for)\\b`,
  'u'
)
// "<n> years into my RevOps career, …", "<n> years ago I started in sales
// operations" (a career-length count), "For more than <n> years, I've worked
// in …" and "Over the past <n> years, I've built …" (a career verb after a
// career-length fronted count; "Over the last <n> years, I have watched CAC
// double" and "For <n> years, I've worked with one client …" with a small
// count stay), and "I've spent (most of) my career in …" (a whole career, no
// count).
const CAREER_CLAUSE = new RegExp(
  `^${QUALIFIER}${YEARS}\\s+into\\s+(?:my|this)\\s+(?:[\\p{L}&/-]+\\s+){0,3}?career\\b|^${QUALIFIER}${LONG_YEARS}\\s+ago,?\\s+I\\s+(?:started|began|got\\s+my\\s+start)\\s+(?:out\\s+)?(?:in|at|as|with)\\b|^(?:[Ff]or|[Oo]ver|[Aa]fter|[Ww]ith|[Aa]cross)\\s+${QUALIFIER}(?:(?:first|last|past)\\s+)?${LONG_YEARS}\\s*,\\s*I(?:['’]ve|\\s+have)?\\s+(?:worked|been|served|spent|led|managed|built)\\b|^I(?:['’]ve|\\s+have)?\\s+(?:spent|built)\\s+(?:(?:most|much|all|the\\s+bulk)\\s+of\\s+)?my\\s+(?:entire\\s+|whole\\s+|early\\s+)?career\\b`,
  'u'
)
const CAREER_FORMS = [
  HAS_YEARS,
  SELF_YEARS,
  AS_SOMEONE,
  YEARS_TAUGHT_ME,
  FRONTED_YEARS,
  PERSONA_YEARS,
  FRONTED_WORKPLACE,
  MY_YEARS,
  MY_JOB,
  PERFECT_CAREER,
  SINCE_CAREER,
  CAREER_CLAUSE,
]

// (b) The author's military background, in a sentence with the author in it.
// The Army or the military needs the author's service: a first-person service
// verb ("I served in the Army", "I was in the military", "I learned discipline
// in the Army", "I joined the U.S. Army"), a fronted unit before the author
// ("After the Army, I …", "In the Guard I …"), possession ("my Army years", "my
// years in the Army", "my time in uniform") or a lesson ("the Army taught me",
// "military service shaped how I …"). A description stays ("I like how
// planning works in the military", "I borrowed the after-action review used
// in the Army", "I sell to customers in the military"), and so do metaphors
// and sayings ("the Army method", "what they say in the Army"). Iraq needs a
// service frame too ("I served in Iraq", "a tour in Iraq", "Iraq taught me"):
// "My biggest client expanded into Iraq" stays. The Guard (not "the Guard
// Insurance team" or "the National Guard Bureau"), the persona's role, MOS and
// the uniform worn need no frame; an adjective ("my uniform naming
// convention") is not the uniform.
const MILITARY_SERVICE = new RegExp(
  [
    '\\bNational\\s+Guard\\b(?!\\s+\\p{Lu}\\p{Ll})',
    '\\b[Tt]he\\s+Guard\\b(?!\\s+\\p{Lu}\\p{Ll})',
    `\\b(?:[Cc]ame|[Mm]oved|[Tt]ransitioned|[Ss]witched|[Rr]etired)\\b[^,.!?;:]{0,40}?\\bfrom\\s+the\\s+(?:${ARMY}|military|Guard|National\\s+Guard)\\b`,
    `\\b[Mm]y\\s+(?:${ARMY}|military|Guard)\\s+(?:service|career|background|experience|training|days|years|time|unit|tour|deployment)\\b`,
    `\\b[Mm]y\\s+(?:years|time|days|service|tours?)\\s+(?:in|with)\\s+(?:the\\s+)?${UNIT}\\b`,
    `\\b(?:[Mm]ilitary|${ARMY})\\s+IT\\b`,
    `\\b(?:${ARMY}|[Mm]ilitary|Guard|Iraq)(?:\\s+(?:life|service|training|years|days|IT(?:\\s+work)?))?\\s+(?:taught|showed|gave|shaped|made|prepared|trained)\\s+(?:me|my|how\\s+I)\\b`,
    `\\b(?:I['’]m|I\\s+am|I\\s+was|[Aa]s)\\s+an?\\s+(?:(?:former|proud|retired)\\s+)?(?:combat|military|${ARMY}|war)\\s+veteran\\b`,
    `\\b[Vv]eteran\\s+of\\s+the\\s+(?:${ARMY}|National\\s+Guard|Guard|military|Iraq\\s+[Ww]ar)\\b`,
    '\\b[Dd]eploy(?:ed|ing|ment)\\s+(?:to|in|into)\\s+(?:Iraq|Afghanistan|Kuwait|the\\s+Middle\\s+East|combat|a\\s+war\\s+zone)\\b',
    '\\b(?:[Ss]erv(?:ed|ing)|[Ss]tationed|[Tt]ours?|[Yy]ears?|[Mm]onths?|[Ww]as|[Ww]ere)\\s+in\\s+Iraq\\b',
    '\\bIraq\\s+(?:was|is)\\s+where\\s+I\\b',
    `^In\\s+Iraq,\\s+(?:${AUTHOR_I}|and\\s+later\\b)`,
    '\\bInformation\\s+Technology\\s+Specialist\\b',
    "\\b(?:[Aa]s|was|I['’]m|I\\s+am)\\s+an?\\s+(?:(?:former|retired)\\s+)?(?:Army\\s+)?(?:IT|Information\\s+Technology)\\s+[Ss]pecialist\\b",
    "\\b(?:[Aa]s|was|I['’]m|I\\s+am)\\s+an?\\s+(?:former\\s+)?25B\\b",
    '\\(25B\\)',
    "\\b(?:[Ww]ore|[Ww]ear|[Ww]earing|[Ww]orn|[Tt]raded|[Hh]ung\\s+up|[Tt]ook\\s+off)\\s+(?:the|a|my)\\s+(?:(?:Army|Guard|military)['’]s?\\s+)?uniform\\b",
    '\\b(?:[Tt]raded|[Hh]ung\\s+up|[Ss]wapped)\\s+my\\s+(?:rifle|fatigues|combat\\s+boots|dog\\s+tags)\\b',
    '\\b[Yy]ears\\s+in\\s+uniform\\b',
    '\\b[Ss]erv(?:e|ed|ing)\\s+(?:my|our)\\s+country\\b',
    '^(?:[Ff]rom\\s+)?2005\\s*(?:-|–|—|to|through|until)\\s*2011\\b',
    '^[Bb]etween\\s+2005\\s+and\\s+2011\\b',
    '\\bI\\s+(?:spent|served)\\s+(?:from\\s+)?2005\\s*(?:-|–|—|to|through|until)\\s*2011\\b',
  ].join('|'),
  'u'
)
// The author's own service verb before the unit: "I served in the Army", "I
// was in the military", "I learned discipline in the Army", "I served two
// tours with the Guard", "I joined the U.S. Army", "I enlisted in …".
const AUTHOR_UNIT = new RegExp(
  `${AUTHOR_I}(?:\\s+(?:have|had|also|first|then|later|once))?(?:\\s+(?:served|learned|trained|spent|worked|started|stationed)\\b[^,.!?;:]{0,50}?\\s+in|\\s+(?:served|trained|deployed|spent)\\b[^,.!?;:]{0,50}?\\s+with|\\s+(?:was|were|been)\\s+(?:in|with)|\\s+(?:joined|left|enlisted\\s+in))\\s+the\\s+(?:${ARMY}|military|Guard)(?![\\p{L}'’])(?!\\s+(?!National\\s)\\p{Lu}\\p{Ll})`,
  'u'
)
// A fronted unit before the author: "After the Army, I …", "In the Guard I
// learned …", "Coming out of the Army, I landed …", "After leaving the Army, I
// …". "In the military, logistics …" (no author) stays.
const FRONTED_UNIT = new RegExp(
  `^(?:[Ii]n|[Aa]fter|[Bb]efore|[Dd]uring|[Ss]ince|[Ll]eaving|[Aa]fter\\s+leaving|(?:[Cc]oming|[Gg]etting)\\s+out\\s+of|[Oo]ut\\s+of)\\s+the\\s+(?:${ARMY}|military|Guard)\\b(?:[^,.!?;:]{0,30},)?\\s*${AUTHOR_I}`,
  'u'
)
// A deployment in the military sense, by possession or kind ("my deployment",
// "a combat deployment", "deployed overseas"), counts only in a sentence
// with no system in it: "My deployment to production failed …", "After my
// deployment, the validation rule started blocking …", "I deployed overseas
// instances of the CPQ" are releases.
const DEPLOYMENT =
  /\b(?:[Cc]ombat|[Mm]ilitary)\s+deployments?\b|\b[Dd]eployed\s+overseas\b|\b[Mm]y\s+(?:(?:combat|military|overseas|first|last)\s+)?deployment\b/u
const SYSTEM =
  /\b(?:production|prod|sandbox(?:es)?|Flows?|CPQ|Salesforce|HubSpot|CRM|org|instances?|validation\s+rules?|releases?|code|dashboards?|models?|cadences?|routing|scoring|feature\s+flags?|apps?|integrations?|rollback)\b/u
// A soldier who is the author: "as a soldier", "I was a soldier", "the lens of
// a soldier", "I still think like a soldier", "Old soldiers like me", "Once a
// soldier, …", a résumé list ("soldier, sales ops lead, analyst"), or a
// soldier's lesson the author carried ("Soldiers learn early that …; I carried
// that into RevOps"). Similes and idioms about others stay: "the way a
// soldier treats a weapons check", "like a soldier coaches a squad", "Reps
// soldier on", "as soldiers holding a line", "I'm no soldier".
const SOLDIER_SELF = new RegExp(
  [
    "\\b(?:I\\s+was|I['’]m|I\\s+am|I(?:['’]ve|\\s+have)\\s+been|[Aa]s|[Ww]as)\\s+an?\\s+(?:(?:former|young|proud|retired|trained)\\s+)?soldier\\b(?!\\s+(?:would|might|does|did|treats|runs|prepares)\\b)",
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
// A relative's service or job is not the author's: "My father served in the
// Army, and I learned discipline from him" and "My brother served in Iraq, and
// I think about him" stay. The author's own possessed or stated service in the
// same sentence is still the author's: "My wife likes to say my years in the
// Army made me allergic to vague plans". (b) and (c) only.
const RELATIVE_SUBJECT =
  /^(?:[Mm]y|[Oo]ur)\s+(?:(?:late|older|younger|own)\s+)?(?:father|mother|dad|mom|parents?|grand(?:father|mother|pa|ma|parents?)|brother|sister|siblings?|uncle|aunt|son|daughter|husband|wife|partner|cousin|friend|neighbou?r|family)\b/u
const OWN_SERVICE = new RegExp(
  `\\b[Mm]y\\s+(?:(?:${ARMY}|military|Guard)\\s+(?:service|career|years|days|time|tour|deployment|unit)|(?:years|time|days|service|tours?)\\s+(?:in|with)\\s+(?:the\\s+)?${UNIT})\\b|${AUTHOR_I}\\s+(?:also\\s+)?(?:served|enlisted|deployed)\\b`,
  'u'
)

// (c) Thryv or HomeVestors in a résumé frame, in a sentence with the author in
// it. "At HomeVestors, I analyze …", "In my work with HomeVestors, I track …",
// "When I was at Thryv, we rebuilt …", "When I joined HomeVestors (in <year>),
// routing was …", "I tracked this cohort for <n> years at HomeVestors", "At
// HomeVestors, I compared <year> to <year> lead cohorts" and "I spent a week
// at HomeVestors headquarters" anchor an anecdote and stay. A role title, a
// tenure, "my current/former role at", "worked at", "now as a", a dated join
// or a move between employers, running a function at the employer, or a span
// at the employer is the résumé; the persona's own titles need no employer
// named.
const EMPLOYER = new RegExp(`\\b${EMPLOYER_NAME}\\b`, 'u')
const PERSONA_ROLE = new RegExp(
  `\\b(?:[Aa]s|I['’]m|I\\s+am|I\\s+was|I(?:['’]ve|\\s+have)\\s+been|I['’]m\\s+(?:\\p{Lu}\\p{Ll}+\\s+)?\\p{Lu}\\p{Ll}+,|work(?:ed|ing|s)?\\s+as|serv(?:e|ed|es|ing)\\s+as|[Mm]y\\s+(?:current\\s+)?(?:role|job|title|position)(?:\\s+at\\s+${EMPLOYER_PLACE})?\\s+(?:as|is))\\s+(?:(?:now|currently|also)\\s+)?(?:(?:an?|the)\\s+)?(?:${EMPLOYER_NAME}(?:\\s+of\\s+America)?['’]s?\\s+)?(?:Franchise\\s+Operations\\s+Analyst|Revenue\\s+Operations\\s+Consultant|Channel\\s+Operations\\s+Lead|Sales\\s+Operations\\s+Analyst|Business\\s+Systems\\s+Specialist|Digital\\s+Marketing\\s+Associate)\\b`,
  'u'
)
// A generic title says a role only when the author holds it: "As Head of
// Revenue Operations at Thryv, I …", "I was a Sales Operations Supervisor at
// Thryv", "In my time at Thryv as a Channel Operations Lead". After an object
// noun "as a" names what the object is treated as ("I log each seller as a
// Lead", "I treat each franchise as a Customer Success Manager would").
const ROLE_LEAD = `(?:(?:^|[,;—–]\\s*|\\b(?:[Nn]ow|[Cc]urrently|[Tt]oday|[Aa]lso|[Tt]hen|[Ll]ater|${EMPLOYER_NAME}(?:\\s+of\\s+America)?)\\s+)[Aa]s|\\bI['’]m|\\bI\\s+am|\\bI\\s+was|\\bI(?:['’]ve|\\s+have)\\s+been|\\bwork(?:ed|ing|s)?\\s+as|\\bserv(?:e|ed|es|ing)\\s+as|\\b[Mm]y\\s+(?:role|job|title|position)\\s+(?:as|is))\\s+(?:(?:now|currently|also)\\s+)?(?:(?:an?|the)\\s+)?`
const EMPLOYER_ROLE = new RegExp(
  `${ROLE_LEAD}(?:(?:\\p{Lu}[\\p{L}-]*\\s+){0,4}?(?:Analyst|Consultant|Specialist|Manager|Director|Coordinator|Administrator|Lead|Associate|Engineer|Architect|Strategist|Representative|Supervisor|Officer)\\b|Head\\s+of\\s+\\p{Lu}[\\p{L}-]*)`,
  'u'
)
const RESUME_FRAME = new RegExp(
  [
    '\\b[Mm]y\\s+(?:current|former|previous|prior|old|last)\\s+(?:role|job|position|employer|company)\\b',
    '\\b[Mm]y\\s+first\\s+(?:role|job|position|employer)\\s+(?:was|at|after|out\\s+of)\\b',
    '\\b[Mm]y\\s+(?:role|job|position|tenure|stint|career)\\s+(?:at|with)\\b',
    '\\b(?:[Nn]ow|[Cc]urrently|[Tt]oday)\\s+(?:I\\s+)?(?:work(?:ing)?\\s+)?as\\s+an?\\b',
    `\\bI\\s+(?:currently\\s+|now\\s+|still\\s+)?work\\s+(?:at|for)\\s+${EMPLOYER_NAME}\\b`,
    `\\b(?:[Ww]orked|[Ss]erved)\\s+(?:[\\p{L}-]+\\s+){0,3}?(?:at|for)\\s+${EMPLOYER_PLACE}`,
    `\\bbeen\\s+(?:at|with)\\s+${EMPLOYER_PLACE}`,
    `\\b[Ss]pent\\s+(?:(?:(?:most|much|all|part)\\s+of\\s+)?my\\s+(?:[\\p{L}-]+\\s+){0,2}?(?:career|twenties|thirties|years)|time|(?:several|many)\\s+years)\\s+(?:at|with)\\s+${EMPLOYER_PLACE}`,
    `(?<![Ww]hen\\sI\\s)\\b(?:[Jj]oined|[Ll]eft|[Ss]tarted\\s+at|[Bb]egan\\s+at)\\s+${EMPLOYER_NAME}(?:\\s+of\\s+America)?\\s+in\\s+(?:\\p{Lu}\\p{Ll}+\\s+)?(?:19|20)\\d\\d\\b`,
    `^${QUALIFIER}${YEARS}\\s+ago,?\\s+I\\s+(?:started|began|joined|left)\\b`,
    `\\b(?:[Bb]efore|[Aa]fter)\\s+(?:joining|leaving)\\s+${EMPLOYER_NAME}\\b`,
    `\\b${EMPLOYER_NAME}\\s+(?:was|has\\s+been|is)\\s+(?:my\\s+(?:home|employer|company|workplace)|where\\s+I\\s+(?:work|worked|spent|started))\\b`,
    `\\bI\\s+(?:ran|run|led|managed|headed|owned)\\s+(?:the\\s+)?(?:[\\p{L}&/-]+\\s+){0,2}?(?:operations|ops|RevOps|enablement|analytics|systems)\\b(?:\\s+(?:team|function|org|department))?\\s+(?:at|for)\\s+${EMPLOYER_PLACE}`,
    `\\bI\\s+(?:was|worked|stayed|served)\\s+(?:at|with|for)\\s+${EMPLOYER_PLACE}\\s+(?:from|between|since)\\s+(?:19|20)\\d\\d\\b`,
    '\\b(?:got|had)\\s+my\\s+start\\b',
    '\\b(?:started|began)\\s+my\\s+career\\b',
    '\\b[Mm]y\\s+career\\s+(?:started|began)\\b',
  ].join('|'),
  'u'
)
// A tenure beside the employer: "I was at Thryv for <n> years", "I spent <n>
// years at Thryv", "…, and I stayed <n> years", "For the better part of <n>
// years, I ran sales operations at Thryv" (a career-length count: "For <n>
// years, I tracked HomeVestors lead cohorts" with a small count is an
// activity), "<n> years at Thryv and a stint at HomeVestors have shaped how I
// …", "At Thryv, where I spent <n> years, …" ("I tracked this cohort for <n> years at HomeVestors" is the span of an
// activity and stays; "I worked with a Thryv rep for <n> years" and "<n>
// years at Thryv’s biggest customer" are someone else's). One lookbehind per
// word count after "for": JavaScriptCore runs a single lookbehind with a
// repeated group about 50 times slower past ~500k characters.
const EMPLOYER_TENURE = new RegExp(
  `${AUTHOR_I}(?:\\s+(?:have|had))?\\s+(?:also\\s+)?(?:(?:spent|worked|served|been|was|stayed)\\s+(?:at|with|for)\\s+(?:the\\s+)?${EMPLOYER_PLACE}\\s+for\\s+${QUALIFIER}${YEARS}|(?:spent|worked|served|stayed)\\s+${QUALIFIER}${YEARS}\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_PLACE}|stayed\\s+(?:for\\s+)?${QUALIFIER}${YEARS})|\\bwhere\\s+I(?:\\s+(?:have|had))?\\s+(?:spent|worked|served)\\s+(?:for\\s+)?${QUALIFIER}${YEARS}|^(?:[Ff]or|[Oo]ver|[Aa]fter|[Ii]n|[Dd]uring|[Ww]ith)\\s+${QUALIFIER}(?:(?:first|last|past)\\s+)?${LONG_YEARS}(?:\\s*,|\\s+(?=I\\b))|\\b(?<![Ff]or\\s)(?<![Ff]or\\s[a-z]{1,12}\\s)(?<![Ff]or\\s[a-z]{1,12}\\s[a-z]{1,12}\\s)(?:${COUNT}[\\s-]+years?|${LONG_UNIT})\\s+(?:at|with)\\s+(?:the\\s+)?${EMPLOYER_PLACE}`,
  'u'
)

/** True when the text is empty or opens with the author-bio or career-summary boilerplate. */
export function isBioBoilerplate(text: string | null | undefined): boolean {
  const trimmed = (text ?? '').trim()
  if (trimmed === '') return true
  const head = recase(trimmed.replace(LEADING_MARKUP, '').slice(0, BOILERPLATE_SCAN_LENGTH))
  if (BIO_OPENER.test(head)) return true
  if (BIO_MENTION.test(head.slice(0, BIO_MENTION_SCAN))) return true
  const first = firstSentence(head)
  if (opensWithCareerTenure(head, first)) return true
  if (!FIRST_PERSON.test(first)) return false
  if (RELATIVE_SUBJECT.test(first)) return OWN_SERVICE.test(first)
  return namesMilitaryService(first) || framesEmployer(first)
}

/** Sentence case for single-case text; mixed-case text is returned as is. */
function recase(head: string): string {
  if (HAS_LOWER.test(head) && HAS_UPPER.test(head)) return head
  return head
    .toLowerCase()
    .replace(PROPER_NAMES, (name) => PROPER_SPELLING[name] ?? name)
    .replace(PRONOUN_I, 'I')
    .replace(SENTENCE_START, (_, lead: string, letter: string) => lead + letter.toUpperCase())
}

function opensWithCareerTenure(head: string, first: string): boolean {
  if (CAREER_SUBJECT.test(head) && TENURE.test(first)) return true
  return CAREER_FORMS.some((form) => form.test(first))
}

function namesMilitaryService(first: string): boolean {
  if (MILITARY_SERVICE.test(first) || AUTHOR_UNIT.test(first) || FRONTED_UNIT.test(first)) {
    return true
  }
  if (DEPLOYMENT.test(first) && !SYSTEM.test(first)) return true
  if (!SOLDIER.test(first) || FIGURATIVE.test(first)) return false
  return SOLDIER_SELF.test(first) || MY_RECORD.test(first) || CARRIED_LESSON.test(first)
}

function framesEmployer(first: string): boolean {
  if (PERSONA_ROLE.test(first)) return true
  if (!EMPLOYER.test(first)) return false
  return EMPLOYER_ROLE.test(first) || RESUME_FRAME.test(first) || EMPLOYER_TENURE.test(first)
}
