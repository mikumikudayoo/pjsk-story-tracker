import {
  catalogEnd, catalogStart, indexedIds, missingTasks, readTasks, renderIssueIndex, renderTasks, replaceCatalog,
  type Catalog, type Comment,
} from "./catalog";

type Issue = { body: string; html_url: string; state: string };
export type IssueApi = {
  issue: () => Promise<Issue>;
  comments: () => Promise<Comment[]>;
  addComment: (body: string) => Promise<Comment>;
  updateIndex: (body: string) => Promise<unknown>;
};

const introduction = `# reading order

open a **checkbox** link and tick the box next to the story in that comment. the comments on this issue hold reading progress. the index below gives the reading order, including new stories added in later comments. each story title opens Fandom.

start with the five main stories, then read by round and unit. use the dates across rounds when following one unit in jp release order.

${catalogStart}

${catalogEnd}`;

function checkLength(body: string): void {
  if (Buffer.byteLength(body, "utf8") > 65_536) {
    throw new Error("GitHub issue text limit reached. Split the index before publishing.");
  }
}

export async function publishChecklist(
  catalog: Catalog, api: IssueApi, migration?: Record<string, boolean>,
): Promise<{ added: number; indexUpdated: boolean }> {
  let issue = await api.issue();
  if (issue.state !== "open") throw new Error("Checklist issue must be open");
  if (migration && (Object.keys(migration).length !== catalog.stories.length ||
      !catalog.stories.every(story => typeof migration[story.id] === "boolean"))) {
    throw new Error("Migration must account for every existing story");
  }
  if (migration && indexedIds(issue.body).length > 0) throw new Error("This issue has already been migrated");

  let tasks = readTasks(await api.comments());
  const missing = missingTasks(catalog, issue.body, tasks, !!migration);
  const provisional = new Map(tasks);
  for (const story of missing) provisional.set(story.id, { checked: false, comment: Number.MAX_SAFE_INTEGER });
  checkLength(replaceCatalog(migration ? introduction : issue.body,
    renderIssueIndex(catalog.stories, provisional, issue.html_url)));

  const checked = new Set(Object.keys(migration ?? {}).filter(id => migration?.[id]));
  const rounds = new Set(missing.map(story => story.round ?? 0));
  let added = 0;
  for (const round of rounds) {
    const pending = missing.filter(story => (story.round ?? 0) === round);
    const body = renderTasks(pending, checked);
    checkLength(body);
    // POST can succeed despite a lost response. A later run re-lists comments before attempting another POST.
    const comment = await api.addComment(body);
    const posted = readTasks([comment]);
    if (posted.size !== pending.length || pending.some(story => !posted.has(story.id))) {
      throw new Error("GitHub did not return the expected checklist comment");
    }
    added += pending.length;
    if (added < missing.length) await Bun.sleep(1_000);
  }

  // The patch below contains index links only. Live task comments are never patched.
  issue = await api.issue();
  if (issue.state !== "open") throw new Error("Checklist issue was closed during the update");
  tasks = readTasks(await api.comments());
  if (missingTasks(catalog, issue.body, tasks, !!migration).length) throw new Error("Checklist comments are incomplete");
  const index = replaceCatalog(migration ? introduction : issue.body,
    renderIssueIndex(catalog.stories, tasks, issue.html_url));
  checkLength(index);
  if (issue.body === index) return { added, indexUpdated: false };
  await api.updateIndex(index);
  return { added, indexUpdated: true };
}
