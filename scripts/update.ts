import { resolve } from "node:path";
import { render, replaceCatalog, validate, type Catalog, type Comment } from "./catalog";
import { discover } from "./discover";
import { publishChecklist, type IssueApi } from "./issue";

const root = resolve(import.meta.dir, "..");
const catalogFile = Bun.file(resolve(root, "stories.json"));
const readmeFile = Bun.file(resolve(root, "README.md"));

async function writeChanges(filename: string, before: string, after: string): Promise<void> {
  if (after !== before) await Bun.write(filename, after);
}

function githubIssue(number: number): IssueApi {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GH_TOKEN;
  if (!repo || !/^[a-z\d_.-]+\/[a-z\d_.-]+$/i.test(repo) || !token) {
    throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required for publishing");
  }
  const api = "https://api.github.com";
  const issue = `${api}/repos/${repo}/issues/${number}`;
  async function request<T>(url: string, method = "GET", body?: string): Promise<{ data: T; next?: string }> {
    if (new URL(url).origin !== api) throw new Error("Unexpected GitHub pagination URL");
    const response = await fetch(url, {
      method,
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "pjsk-story-tracker/1.0",
      },
      body: body === undefined ? undefined : JSON.stringify({ body }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`GitHub ${method} ${new URL(url).pathname}: HTTP ${response.status}`);
    return {
      data: await response.json() as T,
      next: response.headers.get("link")?.match(/<([^>]+)>; rel="next"/)?.[1],
    };
  }
  return {
    issue: async () => (await request<Awaited<ReturnType<IssueApi["issue"]>>>(issue)).data,
    comments: async () => {
      const comments: Comment[] = [];
      let next: string | undefined = issue + "/comments?per_page=100";
      while (next) {
        const page: { data: Comment[]; next?: string } = await request<Comment[]>(next);
        comments.push(...page.data);
        next = page.next;
      }
      return comments;
    },
    addComment: async body => (await request<Comment>(issue + "/comments", "POST", body)).data,
    updateIndex: body => request(issue, "PATCH", body),
  };
}

async function main(): Promise<void> {
  const command = Bun.argv[2];
  const original = await catalogFile.text();
  const catalog = JSON.parse(original) as Catalog;
  validate(catalog);
  if (command === "discover" || command === "render") {
    const next = command === "discover" ? await discover(catalog) : catalog;
    validate(next);
    const readme = await readmeFile.text();
    const rendered = replaceCatalog(readme, render(next.stories, (_, text) => "- " + text));
    if (command === "discover" && JSON.stringify(next) !== JSON.stringify(catalog)) {
      await writeChanges(catalogFile.name!, original, JSON.stringify(next, null, 2) + "\n");
    }
    await writeChanges(readmeFile.name!, readme, rendered);
    console.log(`${next.stories.length - catalog.stories.length} new stories, ${next.review.length} pending review.`);
    for (const item of next.review) console.log(`${item.id} ${item.date} — ${item.reason}`);
    if (process.env.GITHUB_STEP_SUMMARY && next.review.length) {
      const summary = Bun.file(process.env.GITHUB_STEP_SUMMARY);
      const prior = await summary.exists() ? await summary.text() : "";
      await Bun.write(summary, prior + "\n## needs review\n\n" +
        next.review.map(item => `- ${item.id} (${item.date}) — ${item.reason}`).join("\n") + "\n");
    }
    return;
  }
  if (command === "publish" || command === "migrate") {
    const migration = command === "migrate" ? await Bun.file(Bun.argv[3]).json() as Record<string, boolean> : undefined;
    const result = await publishChecklist(catalog, githubIssue(catalog.issue), migration);
    console.log(`Added ${result.added} checkboxes. Issue index ${result.indexUpdated ? "updated" : "unchanged"}.`);
    return;
  }
  throw new Error("Expected discover, render, publish or migrate");
}

await main();
