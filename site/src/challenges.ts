// The challenges in challenges/, by the Tour lesson they belong to: the
// folder's name is the lesson's. Read while the site is built.
import { readChallenge, type Challenge } from "../../src/challenge.js";

export interface LessonChallenge extends Challenge {
  /** The folder and the file's name, like "lists/playlist". A learner's progress is kept under it. */
  id: string;
  /** Its place on the page, for links: "challenge-playlist". */
  anchor: string;
}

// One * for each part of the path, so challenges/solutions/ is left out: the
// solutions never reach the site.
const FILES = import.meta.glob<string>("../../challenges/*/*.tide", { query: "?raw", import: "default", eager: true });

/** A lesson's challenges, in the order of their files' names. `page` is like "tour/lists". */
export function challengesFor(page: string): LessonChallenge[] {
  const folder = `../../challenges/${page.replace(/^tour\//, "")}/`;
  return Object.keys(FILES)
    .filter((path) => page.startsWith("tour/") && path.startsWith(folder))
    .sort()
    .map((path) => {
      const id = path.slice("../../challenges/".length, -".tide".length);
      return { ...readChallenge(FILES[path]), id, anchor: `challenge-${id.split("/")[1].replaceAll("_", "-")}` };
    });
}

/** The heading above them. */
export const challengesTitle = (challenges: LessonChallenge[]) =>
  challenges.length === 1 ? "Challenge" : "Challenges";
