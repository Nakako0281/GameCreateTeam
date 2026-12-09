import { describe, expect, it } from "vitest";
import {
  OWNER,
  RECENT_COMMENT_WINDOW_HOURS,
  selectRecentTrustedComments,
} from "../../scripts/ops_github.mjs";

const nowMs = Date.parse("2026-12-09T00:00:00Z");

function issue(number: number, labels: string[], association = "OWNER") {
  return {
    number,
    title: `Issue ${number}`,
    author_association: association,
    user: { login: association === "OWNER" ? OWNER : "stranger", type: "User" },
    labels: labels.map((name) => ({ name })),
    html_url: `https://example.invalid/issues/${number}`,
    comments: 1,
  };
}

function comment(
  createdAt: string,
  body: string,
  association = "OWNER",
  bot = false,
) {
  return {
    id: Date.parse(createdAt),
    user: bot
      ? { login: "github-actions[bot]", type: "Bot" }
      : { login: association === "OWNER" ? OWNER : "stranger", type: "User" },
    author_association: association,
    created_at: createdAt,
    body,
  };
}

describe("ops_github recent trusted comments (L-34 / #125)", () => {
  it("surfaces a fresh answer on an owner:ai + status:ready issue (the #115 miss)", () => {
    const issues = [issue(115, ["owner:ai", "status:ready"])];
    const map = new Map([
      [115, [comment("2026-12-08T10:00:00Z", "対象URLは次の4件です")]],
    ]);

    const recent = selectRecentTrustedComments(issues, map, { nowMs });

    expect(recent).toHaveLength(1);
    expect(recent[0].number).toBe(115);
    expect(recent[0].labels).toEqual(["owner:ai", "status:ready"]);
    expect(recent[0].latest_trusted_comment.body_preview).toContain("対象URL");
    expect(recent[0].age_hours).toBe(14);
  });

  it("drops comments older than the window and sorts the rest newest first", () => {
    const issues = [
      issue(1, ["owner:ai"]),
      issue(2, ["owner:human"]),
      issue(3, ["owner:ai"]),
    ];
    const map = new Map([
      [1, [comment("2026-12-08T00:00:00Z", "a")]],
      [2, [comment("2026-12-08T20:00:00Z", "b")]],
      [
        3,
        [
          comment(
            new Date(
              nowMs - (RECENT_COMMENT_WINDOW_HOURS + 1) * 3600 * 1000,
            ).toISOString(),
            "old",
          ),
        ],
      ],
    ]);

    const recent = selectRecentTrustedComments(issues, map, { nowMs });

    expect(recent.map((r) => r.number)).toEqual([2, 1]);
  });

  it("never surfaces external comments or issues (L-12)", () => {
    const external = issue(9, [], "NONE");
    const trusted = issue(10, ["owner:ai"]);
    const map = new Map([
      [9, [comment("2026-12-08T23:00:00Z", "x")]],
      [10, [comment("2026-12-08T23:00:00Z", "do this", "NONE")]],
    ]);

    expect(
      selectRecentTrustedComments([external, trusted], map, { nowMs }),
    ).toEqual([]);
  });

  it("ignores bot notifications so they neither appear nor hide an earlier answer", () => {
    const issues = [issue(109, ["type:todo-board"]), issue(94, ["owner:ai"])];
    const map = new Map([
      [
        109,
        [
          comment(
            "2026-12-08T22:00:00Z",
            "@owner 新しいやること",
            "NONE",
            true,
          ),
        ],
      ],
      [
        94,
        [
          comment("2026-12-08T12:00:00Z", "案Cでお願いします"),
          comment("2026-12-08T22:00:00Z", "bot notice", "NONE", true),
        ],
      ],
    ]);

    const recent = selectRecentTrustedComments(issues, map, { nowMs });

    expect(recent.map((r) => r.number)).toEqual([94]);
    expect(recent[0].latest_trusted_comment.body_preview).toBe(
      "案Cでお願いします",
    );
  });
});
