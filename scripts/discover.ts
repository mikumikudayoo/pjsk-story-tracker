import { fandomUrl, type Catalog, type Group, type Review, type Story } from "./catalog";

const dataUrl = "https://raw.githubusercontent.com/Sekai-World/sekai-master-db-diff/main";
const wikiApi = "https://projectsekai.fandom.com/api.php";
const jpUnits: Record<string, Group> = {
  theme_park: "wxs", school_refusal: "n25", street: "vbs", idol: "mmj", light_sound: "ln",
};
const normalTypes = new Set(["marathon", "cheerful_carnival"]);

type Event = { id: number; name: string; unit: string; eventType: string; startAt: number };
type EventStory = { id: number; eventId: number; bannerGameCharacterUnitId?: number; eventStoryEpisodes?: unknown[] };
type StoryUnit = { eventStoryId: number; unit: string; eventStoryUnitRelation: string };
type CharacterUnit = { id: number; gameCharacterId: number };
type Character = { id: number; unit: string; givenNameEnglish: string };
export type JpData = {
  events: Event[];
  eventStories: EventStory[];
  eventStoryUnits: StoryUnit[];
  gameCharacterUnits: CharacterUnit[];
  gameCharacters: Character[];
};
type WikiRow = { title: string; date: string };
type WikiPage = { title: string; ns: number; fullurl?: string; missing?: boolean; revisions?: { size: number }[] };
type WikiQuery = { query?: { pages: WikiPage[]; normalized?: Alias[]; redirects?: Alias[] }; error?: { info: string } };
type Alias = { from: string; to: string };
type FetchJson = <T>(url: string) => Promise<T>;

export async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "pjsk-story-tracker/1.0 (GitHub Actions)" },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return await response.json() as T;
      if (response.status < 500 && response.status !== 429) throw new Error(`HTTP ${response.status} for ${new URL(url).hostname}`);
      if (attempt === 2) throw new Error(`HTTP ${response.status} for ${new URL(url).hostname}`);
    } catch (error) {
      if (attempt === 2 || (error instanceof Error && /^HTTP 4(?!29)/.test(error.message))) throw error;
    }
    await Bun.sleep(1000 * (attempt + 1));
  }
}

function decodeHtml(value: string): string {
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|quot|apos|lt|gt|nbsp));/gi, (_, hex, decimal, named) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) :
      ({ amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " }[named.toLowerCase()] ?? ""));
}

function dateInJp(timestamp: number): string {
  if (!Number.isSafeInteger(timestamp)) throw new Error("Invalid JP event timestamp");
  return new Date(timestamp + 9 * 3_600_000).toISOString().slice(0, 10);
}

export function wikiRows(html: string): Map<number, WikiRow> {
  const rows = new Map<number, WikiRow>();
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (const match of html.matchAll(/<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cell[1]);
    if (cells.length < 9 || !/^\d+$/.test(cells[0].trim())) continue;
    const title = cells[1].match(/<a href="\/wiki\/[^"]+" title="([^"]+)"/)?.[1];
    const date = cells.at(-5)!.split("<br")[0].replace(/<[^>]+>/g, "").trim();
    const stamp = date.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
    if (!title || !stamp || !months.includes(stamp[1])) continue;
    const id = Number(cells[0].trim());
    if (rows.has(id)) throw new Error(`Duplicate JP event ${id} in Fandom index`);
    const month = String(months.indexOf(stamp[1]) + 1).padStart(2, "0");
    rows.set(id, { title: decodeHtml(title), date: `${stamp[3]}-${month}-${stamp[2].padStart(2, "0")}` });
  }
  return rows;
}

function wikiQuery(params: Record<string, string>): string {
  return wikiApi + "?" + new URLSearchParams({ format: "json", formatversion: "2", ...params });
}

async function verifyPage(row: WikiRow, fetchJson: FetchJson): Promise<string | undefined> {
  const reply = await fetchJson<WikiQuery>(wikiQuery({
    action: "query", prop: "info|revisions", inprop: "url", rvprop: "size", redirects: "1",
    titles: `${row.title}|${row.title}/Story`,
  }));
  if (!reply.query || !Array.isArray(reply.query.pages)) throw new Error(reply.error?.info ?? "Invalid Fandom page response");
  const aliases = [...(reply.query.normalized ?? []), ...(reply.query.redirects ?? [])];
  const page = (title: string) => {
    for (const alias of aliases) if (alias.from === title) title = alias.to;
    return reply.query!.pages.find(item => item.title === title && item.ns === 0 && !item.missing &&
      item.fullurl && (item.revisions?.[0]?.size ?? 0) > 0);
  };
  const event = page(row.title);
  if (!event?.fullurl) return;
  const story = page(row.title + "/Story");
  return fandomUrl(story?.title.endsWith("/Story") && story.fullurl ? story.fullurl : event.fullurl);
}

export async function discover(
  catalog: Catalog, now = Date.now(), fetchJson: FetchJson = getJson,
): Promise<Catalog> {
  const datasets = ["events", "eventStories", "eventStoryUnits", "gameCharacterUnits", "gameCharacters"] as const;
  const [events, eventStories, eventStoryUnits, gameCharacterUnits, gameCharacters] = await Promise.all(
    datasets.map(name => fetchJson<unknown[]>(`${dataUrl}/${name}.json`)),
  ) as [Event[], EventStory[], StoryUnit[], CharacterUnit[], Character[]];
  if (![events, eventStories, eventStoryUnits, gameCharacterUnits, gameCharacters].every(value => Array.isArray(value) && value.length) ||
      !events.some(event => event.id === catalog.historyThrough) || new Set(events.map(event => event.id)).size !== events.length ||
      !events.every(event => Number.isSafeInteger(event.id) && event.id > 0 && Number.isSafeInteger(event.startAt) &&
        typeof event.name === "string" && typeof event.eventType === "string")) {
    throw new Error("JP master data is incomplete or has an unexpected format");
  }
  const ids = new Set(catalog.stories.map(story => story.id));
  const upcoming = events.filter(event => event.id > catalog.historyThrough && event.startAt <= now &&
      !ids.has(`jp:${event.id}`) && !Object.hasOwn(catalog.ignored, `jp:${event.id}`))
    .sort((a, b) => a.startAt - b.startAt || a.id - b.id);

  let wiki: Map<number, WikiRow> | undefined;
  const lookup = async (id: number) => {
    if (!wiki) {
      const result = await fetchJson<{ parse?: { text?: string } }>(wikiQuery({
        action: "parse", page: "Event_List", prop: "text",
      }));
      if (typeof result.parse?.text !== "string") throw new Error("Invalid Fandom event index response");
      wiki = wikiRows(result.parse.text);
      if (!wiki.has(catalog.historyThrough)) throw new Error("Fandom event index is incomplete or has changed format");
    }
    return wiki.get(id);
  };

  return await classify(catalog, { events: upcoming, eventStories, eventStoryUnits, gameCharacterUnits, gameCharacters },
    lookup, row => verifyPage(row, fetchJson));
}

export async function classify(
  catalog: Catalog, data: JpData, lookup: (id: number) => Promise<WikiRow | undefined>,
  verify: (row: WikiRow) => Promise<string | undefined>,
): Promise<Catalog> {
  const storyByEvent = new Map(data.eventStories.map(story => [story.eventId, story]));
  const charByUnit = new Map(data.gameCharacterUnits.map(unit => [unit.id, unit.gameCharacterId]));
  const characters = new Map(data.gameCharacters.map(character => [character.id, character]));
  const stories = [...catalog.stories];
  const review: Review[] = [];
  const held = new Set<string>();

  for (const event of data.events) {
    const id = `jp:${event.id}`;
    const date = dateInJp(event.startAt);
    const group = jpUnits[event.unit];
    const story = storyByEvent.get(event.id);
    const main = data.eventStoryUnits.filter(unit => unit.eventStoryId === story?.id &&
      unit.eventStoryUnitRelation === "main").map(unit => unit.unit);
    const banner = characters.get(charByUnit.get(story?.bannerGameCharacterUnitId ?? 0) ?? 0);
    const person = banner?.givenNameEnglish?.toLowerCase().replace(/^./, first => first.toUpperCase());
    const focusKey = `${group}/${person}`;
    const flag = (reason: string, blocksFocus = false) => {
      review.push({ id, date, reason });
      if (blocksFocus && group) held.add(person && banner?.unit === event.unit ? focusKey : group);
    };

    if (!story?.eventStoryEpisodes?.length) {
      flag("JP story chapters are not available yet", !!group && normalTypes.has(event.eventType));
      continue;
    }

    let placement: Pick<Story, "kind" | "round" | "focus">;
    if (event.eventType === "world_bloom") {
      const prior = stories.filter(item => item.group === group && item.kind === "focus" && item.date! <= date)
        .sort((a, b) => b.date!.localeCompare(a.date!) || Number(b.id.slice(3)) - Number(a.id.slice(3)))[0];
      if (!group || main.length !== 1 || main[0] !== event.unit || !prior?.round) {
        flag("World Link has no verified single-unit placement");
        continue;
      }
      placement = { kind: "world-link", round: prior.round };
    } else {
      if (!group || !normalTypes.has(event.eventType) || main.length !== 1 ||
          main[0] !== event.unit || banner?.unit !== event.unit || !person) {
        flag("Check unit, banner focus and in-game Key Story classification", !!group);
        continue;
      }
      if (held.has(focusKey) || held.has(group)) {
        flag("An earlier focus for this character or unit needs review", true);
        continue;
      }
      const prior = stories.filter(item => item.kind === "focus" && item.group === group && item.focus === person)
        .sort((a, b) => a.round! - b.round!);
      if (prior.some((item, i) => item.round !== i + 1 || item.date! > date ||
          (item.date === date && Number(item.id.slice(3)) >= event.id))) {
        flag("Existing focus numbers or dates need review before this event can be numbered", true);
        continue;
      }
      if (!prior.length) {
        flag("No established focus sequence for this character", true);
        continue;
      }
      placement = { kind: "focus", round: prior.length + 1, focus: person };
    }

    const row = await lookup(event.id);
    if (!row || row.date !== date) {
      flag(row ? "Fandom and JP release dates disagree" : "Fandom event index has no verified entry yet", placement.kind === "focus");
      continue;
    }
    const url = await verify(row);
    if (!url) {
      flag("Fandom has no verified story or event page yet", placement.kind === "focus");
      continue;
    }
    stories.push({ id, group, title: row.title, url, date, ...placement });
  }

  return { ...catalog, stories, review: review.sort((a, b) => Number(a.id.slice(3)) - Number(b.id.slice(3))) };
}
