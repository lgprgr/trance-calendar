import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  advanceSchedule,
  aggregateStats,
  fetchABGTEpisode,
  fetchNewYearSpecial,
  fetchASOTEpisode,
} from "./update-data.mjs";

const execFileAsync = promisify(execFile);

const ASOT_EPISODES = Array.from(
  { length: 49 },
  (_, index) => 1258 + index,
);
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

const special = await fetchNewYearSpecial(curlFetch);
const allEpisodes = [...asotEpisodes, ...abgtEpisodes, special].filter(Boolean);
for (const episode of allEpisodes) {
  const index = existingEpisodes.findIndex(
    (item) => item.show === episode.show && item.number === episode.number &&
      (episode.number !== null || item.date === episode.date),
  );
  if (index === -1) existingEpisodes.push(episode);
  else existingEpisodes[index] = { ...existingEpisodes[index], ...episode };
}

const updatedAt = new Date().toISOString();
shows.updatedAt = updatedAt;

for (const episode of existingEpisodes) {
  const show = shows.shows.find((item) => item.id === episode.show);
  if (show) advanceSchedule(show, episode);
}

const stats = aggregateStats(existingEpisodes, updatedAt);
await Promise.all([
  writeFile("./data/shows.json", `${JSON.stringify(shows, null, 2)}\n`),
  writeFile("./data/episodes.json", `${JSON.stringify(existingEpisodes, null, 2)}\n`),
  writeFile("./data/stats.json", `${JSON.stringify(stats, null, 2)}\n`),
]);

console.log(
  `Stored ${asotEpisodes.filter(Boolean).length} ASOT and ${abgtEpisodes.length} ABGT episodes.`,
);
