import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  aggregateStats,
  fetchABGTEpisode,
  fetchASOTEpisode,
} from "./update-data.mjs";

const execFileAsync = promisify(execFile);

const ASOT_EPISODES = Array.from(
  { length: 49 },
  (_, index) => 1258 + index,
).filter((number) => number !== 1271);
const ABGT_EPISODES = Array.from(
  { length: 48 },
  (_, index) => 659 + index,
);

async function curlFetch(url) {
  const { stdout } = await execFileAsync(
    "curl",
    ["-sSL", "-A", "Mozilla/5.0", "-w", "\n%{http_code}", url],
    { maxBuffer: 20 * 1024 * 1024, timeout: 30000 },
  );
  const statusMatch = stdout.match(/\n(\d{3})$/);
  const status = statusMatch ? Number(statusMatch[1]) : 200;
  const body = statusMatch
    ? stdout.slice(0, -statusMatch[0].length)
    : stdout;

  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  };
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const item = items[index++];
      results.push(await mapper(item));
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker),
  );
  return results;
}

const [shows, existingEpisodes] = await Promise.all([
  readFile("./data/shows.json", "utf8").then(JSON.parse),
  readFile("./data/episodes.json", "utf8").then(JSON.parse),
]);

const [asotEpisodes, abgtEpisodes] = await Promise.all([
  mapWithConcurrency(ASOT_EPISODES, 4, (number) =>
    fetchASOTEpisode(number, curlFetch),
  ),
  mapWithConcurrency(ABGT_EPISODES, 4, (number) =>
    fetchABGTEpisode(number, curlFetch),
  ),
]);

const allEpisodes = [...asotEpisodes, ...abgtEpisodes];
for (const episode of allEpisodes) {
  const index = existingEpisodes.findIndex(
    (item) => item.show === episode.show && item.number === episode.number,
  );
  if (index === -1) existingEpisodes.push(episode);
  else existingEpisodes[index] = episode;
}

const updatedAt = new Date().toISOString();
shows.updatedAt = updatedAt;

const asot = shows.shows.find((show) => show.id === "asot");
const abgt = shows.shows.find((show) => show.id === "abgt");
asot.latestEpisode = {
  number: 1306,
  title: "A State of Trance 1306",
  date: "2026-12-03",
};
asot.nextEpisode = {
  number: 1307,
  title: "A State of Trance 1307",
  date: "2026-12-10",
};
abgt.latestEpisode = {
  number: 706,
  title: "Group Therapy 706",
  date: "2026-12-04",
};
abgt.nextEpisode = {
  number: 707,
  title: "Group Therapy 707",
  date: "2026-12-11",
};

const stats = aggregateStats(existingEpisodes, updatedAt);
await Promise.all([
  writeFile("./data/shows.json", `${JSON.stringify(shows, null, 2)}\n`),
  writeFile("./data/episodes.json", `${JSON.stringify(existingEpisodes, null, 2)}\n`),
  writeFile("./data/stats.json", `${JSON.stringify(stats, null, 2)}\n`),
]);

console.log(
  `Stored ${asotEpisodes.length} ASOT and ${abgtEpisodes.length} ABGT episodes.`,
);
