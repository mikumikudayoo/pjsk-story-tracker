import { describe, expect, test } from "bun:test";
import {
  missingTasks, ordered, readTasks, render, renderTasks, replaceCatalog, validate, type Catalog, type Comment, type Story,
} from "./catalog";
import { discover, type JpData } from "./discover";
import { publishChecklist, type IssueApi } from "./issue";

const baseline = await Bun.file(new URL("../stories.json", import.meta.url)).json() as Catalog;
const fandom = "https://projectsekai.fandom.com/wiki/";

function table(id: number, title: string, date: string): string {
  return `<tr><td>${id}</td><td><span><a href="/wiki/${title}" title="${title}"></a></span></td>` +
    `<td></td><td></td><td>${date}<br />later</td><td></td><td></td><td></td><td></td></tr>`;
}

function sources(fandomUnavailable = false, earlierMissing = false) {
  const data: JpData = {
    events: [
      { id: 228, name: "old", unit: "street", eventType: "marathon", startAt: 1 },
      { id: 229, name: "Toya", unit: "street", eventType: "marathon", startAt: Date.parse("2026-12-10T15:05Z") },
      { id: 230, name: "Rui", unit: "theme_park", eventType: "marathon", startAt: Date.parse("2026-12-12T06:00Z") },
      { id: 231, name: "mixed", unit: "none", eventType: "marathon", startAt: Date.parse("2026-12-13T06:00Z") },
      { id: 232, name: "Toya", unit: "street", eventType: "marathon", startAt: Date.parse("2026-12-14T06:00Z") },
      { id: 233, name: "future", unit: "theme_park", eventType: "marathon", startAt: Date.parse("2026-12-31T06:00Z") },
    ],
    eventStories: [229, 230, 231, 232, 233].map((id, index) =>
      ({ id: id + 100, eventId: id, bannerGameCharacterUnitId: index % 2 === 0 ? 19 : 14, eventStoryEpisodes: [{}] })),
    eventStoryUnits: [{ eventStoryId: 329, unit: "street", eventStoryUnitRelation: "main" },
      { eventStoryId: 330, unit: "theme_park", eventStoryUnitRelation: "main" },
      { eventStoryId: 331, unit: "street", eventStoryUnitRelation: "main" },
      { eventStoryId: 332, unit: "street", eventStoryUnitRelation: "main" }],
    gameCharacterUnits: [{ id: 19, gameCharacterId: 1 }, { id: 14, gameCharacterId: 2 }],
    gameCharacters: [{ id: 1, unit: "street", givenNameEnglish: "TOYA" },
      { id: 2, unit: "theme_park", givenNameEnglish: "RUI" }],
  };
  data.eventStories.find(story => story.eventId === 232)!.bannerGameCharacterUnitId = 19;
  const titles = ["Toya Story", "Rui Story", "Later Story"];
  return async <T>(url: string): Promise<T> => {
    const endpoint = new URL(url);
    if (endpoint.hostname === "raw.githubusercontent.com") {
      const name = endpoint.pathname.split("/").at(-1)!.replace(".json", "") as keyof JpData;
      return data[name] as T;
    }
    if (endpoint.searchParams.get("action") === "parse") {
      return { parse: { text: table(228, "Old", "Nov 30, 2026") +
        (earlierMissing ? "" : table(229, titles[0], "Dec 11, 2026")) +
        table(230, titles[1], "Dec 12, 2026") + table(232, titles[2], "Dec 14, 2026") } } as T;
    }
    const title = endpoint.searchParams.get("titles")!.split("|")[0];
    if (fandomUnavailable && title === titles[1]) throw new Error("Fandom network failure");
    const page = (name: string) => ({ title: name, ns: 0, fullurl: fandom + name.replaceAll(" ", "_"), revisions: [{ size: 80 }] });
    return { query: { pages: [page(title), title === titles[0]
      ? { title: title + "/Story", ns: 0, missing: true }
      : page(title + "/Story")] } } as T;
  };
}

const now = Date.parse("2026-12-15T00:00Z");

describe("official YouTube playlists", () => {
  const main = baseline.stories.find(story => story.id === "main:n25")!;
  const playlist = main.youtube!;
  const story = { ...main, youtube: { ...playlist, localization: "unverified" as const } };

  test("prints Fandom, the direct playlist, and the verification and episode order notes", () => {
    const markdown = render([story], (_, text) => text);
    expect(markdown).toContain(`[${story.title}](${story.url}) · [official YouTube playlist](${playlist.url})`);
    expect(markdown).toContain("(localization unverified)");
    expect(markdown).toContain("play episodes 17 and 18 in number order");
    const verified = { ...story, youtube: { ...playlist, localization: "verified" as const } };
    expect(render([verified], (_, text) => text)).not.toContain("localization unverified");
    expect(render([{ ...story, youtube: undefined }], (_, text) => text)).toContain(
      "no official YouTube playlist found",
    );
  });

  test("rejects non-playlist URLs, injected markup, duplicate links, and invalid episode notes", () => {
    const withPlaylist = (youtube: Story["youtube"]) => ({
      ...baseline, stories: baseline.stories.map(item => item.id === main.id ? { ...item, youtube } : item),
    });
    for (const url of [
      "https://www.youtube.com/@HATSUNEMIKUCOLORFULSTAGE/search?query=story",
      "https://www.youtube.com/watch?v=episode",
      playlist.url.replace("www.youtube.com", "example.org"),
      playlist.url + "&index=1",
      playlist.url + ")",
      baseline.stories.find(item => item.id === "main:wxs")!.youtube!.url,
    ]) {
      expect(() => validate(withPlaylist({ ...playlist, url }))).toThrow("Invalid or duplicate YouTube playlist");
    }
    expect(() => validate(withPlaylist({ ...playlist, episodes: 0 }))).toThrow("Invalid or duplicate YouTube playlist");
    expect(() => validate(withPlaylist({ ...playlist, outOfOrder: [17, 99] }))).toThrow("Invalid YouTube episode order note");
  });
});

describe("story discovery", () => {
  test("uses JP dates, verified Fandom pages, existing focus numbers and group-first order", async () => {
    const next = await discover(baseline, now, sources());
    validate(next);
    const found = next.stories.slice(baseline.stories.length);
    expect(found).toEqual([
      { id: "jp:229", group: "vbs", kind: "focus", round: 8, focus: "Toya", date: "2026-12-11",
        title: "Toya Story", url: fandom + "Toya_Story" },
      { id: "jp:230", group: "wxs", kind: "focus", round: 7, focus: "Rui", date: "2026-12-12",
        title: "Rui Story", url: fandom + "Rui_Story/Story" },
      { id: "jp:232", group: "vbs", kind: "focus", round: 9, focus: "Toya", date: "2026-12-14",
        title: "Later Story", url: fandom + "Later_Story/Story" },
    ]);
    const roundSeven = ordered(next.stories).filter(story => story.round === 7);
    expect(roundSeven.slice(0, 5).map(story => story.group)).toEqual(["wxs", "wxs", "wxs", "wxs", "n25"]);
    expect(roundSeven.slice(0, 4).map(story => story.date)).toEqual(["2026-02-19", "2026-06-20", "2026-09-14", "2026-12-12"]);
    expect(next.review.map(item => item.id)).toEqual(["jp:231"]);
    expect(await discover(next, now, sources())).toEqual(next);
    expect(next.stories.find(story => story.id === "main:wxs")?.youtube).toEqual(
      baseline.stories.find(story => story.id === "main:wxs")?.youtube,
    );
  });

  test("holds a later focus when an earlier focus has no verified page", async () => {
    const next = await discover(baseline, now, sources(false, true));
    expect(next.review.map(item => item.id)).toEqual(["jp:229", "jp:231", "jp:232"]);
    expect(next.stories.slice(baseline.stories.length).map(item => item.id)).toEqual(["jp:230"]);
  });

  test("keeps curated corrections and explicit ignore decisions", async () => {
    const corrected = structuredClone(baseline);
    const row = corrected.stories.find(story => story.id === "jp:228")!;
    row.title = "Manually corrected title";
    row.note = "Reviewed manually";
    corrected.ignored["jp:231"] = "Optional mixed story left out";
    const next = await discover(corrected, now, sources());
    expect(next.stories.find(story => story.id === row.id)).toEqual(row);
    expect(next.ignored).toEqual(corrected.ignored);
    expect(next.review).toEqual([]);
    expect(replaceCatalog("my note\n<!-- catalog:start -->\n<!-- catalog:end -->\n", "new")).toStartWith("my note\n");
  });

  test("a failed fetch after finding a story leaves the input unchanged", async () => {
    const saved = structuredClone(baseline);
    await expect(discover(saved, now, sources(true))).rejects.toThrow("Fandom network failure");
    expect(saved).toEqual(baseline);
  });
});

describe("issue publishing", () => {
  const catalog: Catalog = { ...baseline, stories: baseline.stories.filter(story => story.kind === "main") };
  const migration = Object.fromEntries(catalog.stories.map(story => [story.id, story.id === "main:wxs"]));
  const newStory = baseline.stories.find(story => story.id === "jp:3") as Story;

  function setup() {
    const state = { body: "Migration pending", comments: [] as Comment[], edits: 0, failAfterPost: false };
    const api: IssueApi = {
      issue: async () => ({ body: state.body, state: "open", html_url: "https://github.com/example/tracker/issues/1" }),
      comments: async () => structuredClone(state.comments),
      addComment: async body => {
        const comment = { id: state.comments.length + 100, body };
        state.comments.push(comment);
        if (state.failAfterPost) throw new Error("Lost response after POST");
        return comment;
      },
      updateIndex: async body => { state.body = body; state.edits++; },
    };
    return { state, api };
  }

  test("preserves checked, unchecked and concurrent user changes, and a rerun is a no-op", async () => {
    const { state, api } = setup();
    await publishChecklist(catalog, api, migration);
    const old = state.comments[0];
    expect(readTasks([old]).get("main:wxs")?.checked).toBe(true);
    const addComment = api.addComment;
    api.addComment = async body => {
      old.body = old.body.replace("- [x] [Wonderlands", "- [ ] [Wonderlands")
        .replace("- [ ] [Nightcord", "- [x] [Nightcord");
      return addComment(body);
    };
    const updated = { ...catalog, stories: [...catalog.stories, newStory] };
    expect(await publishChecklist(updated, api)).toEqual({ added: 1, indexUpdated: true });
    const tasks = readTasks(state.comments);
    expect(tasks.get("main:wxs")?.checked).toBe(false);
    expect(tasks.get("main:n25")?.checked).toBe(true);
    expect(tasks.get("jp:3")?.checked).toBe(false);
    expect(state.body).not.toContain("- [x]");
    expect(await publishChecklist(updated, api)).toEqual({ added: 0, indexUpdated: false });
    expect(state.edits).toBe(2);
    expect(state.comments).toHaveLength(2);
  });

  test("recovers a lost POST response without creating duplicates", async () => {
    const { state, api } = setup();
    await publishChecklist(catalog, api, migration);
    const updated = { ...catalog, stories: [...catalog.stories, newStory] };
    state.failAfterPost = true;
    await expect(publishChecklist(updated, api)).rejects.toThrow("Lost response");
    expect(await publishChecklist(updated, api)).toEqual({ added: 0, indexUpdated: true });
    expect(state.comments).toHaveLength(2);
  });

  test("publishes a playlist backfill in the live index without editing existing tasks", async () => {
    const { state, api } = setup();
    const mainsWithoutPlaylists = {
      ...catalog, stories: catalog.stories.map(story => ({ ...story, youtube: undefined })),
    };
    await publishChecklist(mainsWithoutPlaylists, api, migration);
    state.body = state.body.replace(/<!-- youtube:start -->[\s\S]*?<!-- youtube:end -->/,
      "<!-- youtube:start -->\nold search guide\n<!-- youtube:end -->");
    const before = structuredClone(state.comments);
    expect(await publishChecklist(catalog, api)).toEqual({ added: 0, indexUpdated: true });
    expect(state.comments).toEqual(before);
    expect(state.body).not.toContain("old search guide");
    expect(state.body).toContain("](https://www.youtube.com/playlist?list=");
    expect(state.body).toContain("#issuecomment-100");
    expect(await publishChecklist(catalog, api)).toEqual({ added: 0, indexUpdated: false });
  });

  test("refuses missing, removed or duplicated progress instead of recreating it", async () => {
    const { state, api } = setup();
    await publishChecklist(catalog, api, migration);
    expect(() => missingTasks(catalog, state.body, new Map(), false)).toThrow("Restore the comment");
    const tasks = readTasks(state.comments);
    expect(() => missingTasks({ ...catalog, stories: [] }, state.body, tasks, false)).toThrow("Refusing to drop");
    const dupe = { id: 201, body: renderTasks(catalog.stories, new Set()) };
    expect(() => readTasks([...state.comments, dupe])).toThrow("duplicate task");
  });
});
