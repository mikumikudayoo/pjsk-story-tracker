# maintaining the story tracker

[issue #1](https://github.com/mikumikudayoo/pjsk-story-tracker/issues/1) is the source of truth for reading progress. its body is a sorted index. each **checkbox** link goes to an interactive task-list comment on the same issue. github lacks conditional issue edits, so the updater only posts new task comments. it never rewrites existing checkboxes. the issue index omits completion state, and the README is a catalog without task boxes.

## editing story data

edit `stories.json`. keep each story's `id` when correcting other fields. `main:<group>` is a launch main story and `jp:<event id>` is a JP event. valid groups in order are `wxs`, `n25`, `vbs`, `mmj`, `ln`, then `mixed` for cross-group events.

| field | meaning |
| --- | --- |
| `kind` | `main`, `focus`, `key-mixed`, `world-link`, or `extra` |
| `title`, `url` | canonical Fandom title and verified page. prefer the dedicated `/Story` page. use the event page when Fandom lacks a story page |
| `date` | original JP start date as `YYYY-MM-DD` in Japan Standard Time, required for an event |
| `round` | positive integer for an event. for a focus it is the character's established focus number |
| `focus` | established character display name for a numbered focus, such as `Mizuki`. the renderer adds the number |
| `series`, `note` | optional verified World Link series number and a short, spoiler-free note |
| `youtube` | optional official English-channel playlist metadata. record the direct playlist URL, numbered episode count excluding a main story's opening, localization status, and any reversed episode pair |

the five mains go first. events sort by round, then group, then JP start date, then numeric event id. key mixed events go in the group with the verified in-game Key Story badge and beside the neighboring numbered focuses. unit World Links use their unit's block and do not consume a character focus number. for newly found unit World Links, the default slot is the last released focus round for that unit. cross-group World Links and curated extras go after the five groups in the round they accompany. dates across rounds give the original JP release order. for instance, Saki2 originally came before Ichika1.

the updater treats existing rows as curated and leaves their fields intact. fix a Fandom link or classification in the catalog by editing the existing row. optionally correct its displayed label or link in the matching issue comment as well. keep every `<!-- story:… -->` marker and checkbox state intact in that comment. a user can still click a checkbox without editing Markdown. keep the comments and the generated index on issue #1 so the updater can detect a missing task instead of recreating it unchecked.

for YouTube, start at the [official English channel's playlist tab](https://www.youtube.com/@HATSUNEMIKUCOLORFULSTAGE/playlists). confirm that the playlist and every episode belong to that channel, match the story, and cover the numbered episodes in the game archive. set `localization` to `verified` after checking that the game's dialogue and UI are in English in the recording itself. while playback evidence is unavailable, set it to `unverified` so the generated index discloses that. leave `youtube` unset when no matching official playlist was found. discovery leaves curated playlist metadata intact and newly discovered stories display the missing-playlist label until reviewed.

## reviewing discoveries

`historyThrough` is the fixed JP event id covered by the initial audit. the updater revisits all released events above it that lack a catalog row or an explicit ignore entry. it uses the [JP game-data mirror](https://github.com/Sekai-World/sekai-master-db-diff) for original time, story unit and banner character. it checks the event id and date against the [Fandom event index](https://projectsekai.fandom.com/wiki/Event_List) and resolves page existence and canonical URLs through Fandom's public MediaWiki API. a new numbered focus requires agreement between the event unit, primary story unit and banner character, plus a complete earlier sequence for that character. future events, uncertain mixed classifications and unresolved Fandom links cannot consume a published focus number.

`review` is the generated queue. for a resolved event add a verified row to `stories`, or add its id and a reason to `ignored` if it is outside the reading list. remove the corresponding `review` entry in the same edit. keep historically audited rows and task ids intact. for ordinary mixed events and recaps, an ignore decision keeps them out of future reviews. for a true mixed Key Story, verify the badge before adding `key-mixed`.

## updating

1. run `bun test`.
2. after editing the data, run `bun scripts/update.ts render` and commit the catalog and README together. put any README prose edits outside the `catalog:start` and `catalog:end` markers.
3. run [Update reading checklist](https://github.com/mikumikudayoo/pjsk-story-tracker/actions/workflows/reading-checklist.yml) from **Actions → Run workflow**. it also runs daily at 01:27 UTC. it uses the built-in token with contents and issues write access.

the run commits the catalog before publishing checkboxes. a later run can finish an interrupted publish. if a publish response was lost, the next run re-reads existing task markers before posting anything. parallel runs of this workflow are serialized and git pushes use normal fast-forward checks. no-op runs leave the branch and issue alone. the workflow reports ambiguous events in the run summary and in `stories.json`.
