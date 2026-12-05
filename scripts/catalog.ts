export const groups = {
  wxs: "Wonderlands×Showtime",
  n25: "Nightcord at 25:00",
  vbs: "Vivid BAD SQUAD",
  mmj: "MORE MORE JUMP!",
  ln: "Leo/need",
  mixed: "Cross-group",
} as const;
export type Group = keyof typeof groups;
const groupOrder = Object.keys(groups) as Group[];

export type Story = {
  id: string;
  group: Group;
  kind: "main" | "focus" | "key-mixed" | "world-link" | "extra";
  title: string;
  url: string;
  date?: string;
  round?: number;
  focus?: string;
  series?: number;
  note?: string;
};

export type Review = { id: string; date: string; reason: string };
export type Catalog = {
  issue: number;
  historyThrough: number;
  ignored: Record<string, string>;
  stories: Story[];
  review: Review[];
};

const storyId = '(main:(?:wxs|n25|vbs|mmj|ln)|jp:[1-9][0-9]*)';
const idPattern = new RegExp(`^${storyId}$`);
const kinds = new Set(["main", "focus", "key-mixed", "world-link", "extra"]);

function oneLine(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !/[\r\n<>]/.test(value);
}

export function fandomUrl(value: string): string {
  const url = new URL(value);
  if (url.origin !== "https://projectsekai.fandom.com" ||
      !url.pathname.startsWith("/wiki/") || url.pathname === "/wiki/" ||
      url.username || url.password || url.search || url.hash || /\s/.test(value)) {
    throw new Error(`Invalid Fandom URL: ${value}`);
  }
  return url.href.replaceAll("(", "%28").replaceAll(")", "%29");
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function day(value?: string): boolean {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function validate(catalog: Catalog): void {
  if (!catalog || !positive(catalog.issue) || !positive(catalog.historyThrough) ||
      !Array.isArray(catalog.stories) || !Array.isArray(catalog.review) ||
      !catalog.ignored || typeof catalog.ignored !== "object" || Array.isArray(catalog.ignored)) {
    throw new Error("Invalid catalog structure");
  }
  const ids = new Set<string>();
  const focusNumbers = new Set<string>();
  const mains = new Set<Group>();
  for (const story of catalog.stories) {
    if (!story || !idPattern.test(story.id) || ids.has(story.id) || !Object.hasOwn(groups, story.group) ||
        !kinds.has(story.kind) || !oneLine(story.title) || (story.note !== undefined && !oneLine(story.note))) {
      throw new Error(`Invalid or duplicate story: ${story?.id}`);
    }
    ids.add(story.id);
    fandomUrl(story.url);
    if (story.kind === "main") {
      if (story.id !== `main:${story.group}` || story.round !== undefined || story.date !== undefined) {
        throw new Error(`Invalid main story: ${story.id}`);
      }
      mains.add(story.group);
    } else if (!story.id.startsWith("jp:") || !day(story.date) || !positive(story.round)) {
      throw new Error(`Invalid event placement: ${story.id}`);
    }
    if (story.kind === "focus") {
      const number = `${story.group}/${story.focus}/${story.round}`;
      if (!oneLine(story.focus) || story.group === "mixed" || focusNumbers.has(number)) {
        throw new Error(`Invalid or duplicate focus: ${number}`);
      }
      focusNumbers.add(number);
    } else if (story.focus !== undefined) {
      throw new Error(`Only unit focuses have a focus name: ${story.id}`);
    }
    if (story.series !== undefined && (story.kind !== "world-link" || !positive(story.series))) {
      throw new Error(`Invalid World Link series: ${story.id}`);
    }
  }
  for (const group of groupOrder.slice(0, -1)) {
    if (!mains.has(group)) throw new Error(`Missing main story: ${group}`);
  }
  for (const [id, reason] of Object.entries(catalog.ignored)) {
    if (!/^jp:[1-9][0-9]*$/.test(id) || ids.has(id) || !oneLine(reason)) throw new Error(`Invalid ignore entry: ${id}`);
    ids.add(id);
  }
  for (const item of catalog.review) {
    if (!item || !/^jp:[1-9][0-9]*$/.test(item.id) || ids.has(item.id) || !day(item.date) || !oneLine(item.reason)) {
      throw new Error(`Invalid review entry: ${item?.id}`);
    }
    ids.add(item.id);
  }
}

export function ordered(stories: Story[]): Story[] {
  return [...stories].sort((a, b) =>
    (a.round ?? 0) - (b.round ?? 0) ||
    groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
    (a.date ?? "").localeCompare(b.date ?? "") ||
    Number(a.id.split(":")[1]) - Number(b.id.split(":")[1]));
}

function escape(text: string): string {
  return text.replace(/[\\`*_[\]~<>|]/g, "\\$&");
}

function storyLine(story: Story): string {
  const label = `[${escape(story.title)}](${fandomUrl(story.url)})`;
  if (story.kind === "main") return label;
  const type = {
    focus: `**${story.focus ? escape(story.focus) : ""}${story.round}**`,
    "key-mixed": "key mixed",
    "world-link": `${story.group === "mixed" ? "" : "key "}World Link${story.series ? ` ${story.series}` : ""}`,
    extra: "suggested extra",
  }[story.kind];
  const page = new URL(story.url).pathname.endsWith("/Story") ? "" : " · event page only";
  return `\`${story.date}\` ${type} · ${label}${page}${story.note ? ` · ${escape(story.note)}` : ""}`;
}

export function render(stories: Story[], line: (story: Story, text: string) => string): string {
  let round = -1;
  let group: Group | undefined;
  const lines: string[] = [];
  for (const story of ordered(stories)) {
    if ((story.round ?? 0) !== round) {
      round = story.round ?? 0;
      lines.push(round ? `## round ${round}` : "## main stories", "");
      group = undefined;
    }
    if (round && group !== story.group) {
      group = story.group;
      lines.push(`### ${groups[group]}`, "");
    }
    lines.push(line(story, storyLine(story)));
  }
  return lines.join("\n").replace(/\n(?=#)/g, "\n\n") + "\n";
}

export const catalogStart = "<!-- catalog:start -->";
export const catalogEnd = "<!-- catalog:end -->";

export function replaceCatalog(markdown: string, body: string): string {
  const before = markdown.indexOf(catalogStart);
  const after = markdown.indexOf(catalogEnd);
  if (before === -1 || after <= before ||
      markdown.lastIndexOf(catalogStart) !== before || markdown.lastIndexOf(catalogEnd) !== after) {
    throw new Error("Expected one pair of catalog markers");
  }
  return markdown.slice(0, before + catalogStart.length) + "\n\n" + body.trim() + "\n\n" + markdown.slice(after);
}

export type Task = { checked: boolean; comment: number };
export type Comment = { id: number; body: string };
const taskMarker = "<!-- reading-checklist:tasks -->";

export function readTasks(comments: Comment[]): Map<string, Task> {
  const tasks = new Map<string, Task>();
  const linePattern = new RegExp(`^- \\[([ xX])\\] .+ <!-- story:${storyId} -->[ \\t]*$`);
  for (const comment of comments) {
    const lines = comment.body.split(/\r?\n/);
    if (lines[0] !== taskMarker) continue;
    for (const line of lines.slice(1)) {
      if (!line.startsWith("- [") && !line.includes("<!-- story:")) continue;
      const match = line.match(linePattern);
      if (!match || tasks.has(match[2])) throw new Error(`Malformed or duplicate task in comment ${comment.id}`);
      tasks.set(match[2], { checked: match[1].toLowerCase() === "x", comment: comment.id });
    }
  }
  return tasks;
}

export function renderTasks(stories: Story[], checked: Set<string>): string {
  return taskMarker + "\n\n" + render(stories, (story, text) =>
    `- [${checked.has(story.id) ? "x" : " "}] ${text} <!-- story:${story.id} -->`);
}

export function indexedIds(body: string): string[] {
  return [...body.matchAll(new RegExp(`<!-- index:${storyId} -->`, "g"))].map(match => match[1]);
}

export function missingTasks(catalog: Catalog, body: string, tasks: Map<string, Task>, migrating: boolean): Story[] {
  const index = indexedIds(body);
  if (!migrating && (!index.length || new Set(index).size !== index.length)) {
    throw new Error("Issue has no valid progress index. Restore its index before updating.");
  }
  for (const id of index) {
    if (!tasks.has(id)) throw new Error(`Progress task ${id} is missing. Restore the comment before updating.`);
  }
  const known = new Set(catalog.stories.map(story => story.id));
  for (const id of tasks.keys()) {
    if (!known.has(id)) throw new Error(`Refusing to drop task ${id}. Restore it in the catalog.`);
  }
  return ordered(catalog.stories.filter(story => !tasks.has(story.id)));
}

export function renderIssueIndex(stories: Story[], tasks: Map<string, Task>, issueUrl: string): string {
  return render(stories, (story, text) => {
    const task = tasks.get(story.id);
    if (!task) throw new Error(`Story ${story.id} has no checkbox`);
    return `- ${text} · [checkbox](${issueUrl}#issuecomment-${task.comment}) <!-- index:${story.id} -->`;
  });
}
