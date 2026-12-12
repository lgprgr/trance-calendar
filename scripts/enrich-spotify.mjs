import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  aggregateStats,
  attachSpotifyUrls,
  fetchASOTEpisode,
  fetchSpotifyTrackUrl,
  getSpotifySearchUrl,
} from "./update-data.mjs";

const execFileAsync = promisify(execFile);

async function curlFetch(url, options = {}) {
  const args = ["-sSL", "-A", "Mozilla/5.0", "-w", "\n%{http_code}"];
  if (options.method) args.push("-X", options.method);
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    args.push("-H", `${name}: ${value}`);
  }
  if (options.body) args.push("--data-binary", options.body);
  args.push(url);

  const { stdout } = await execFileAsync("curl", args, {
    maxBuffer: 20 * 1024 * 1024,
    timeout: 30000,
  });
  const statusMatch = stdout.match(/\n(\d{3})$/);
  const status = statusMatch ? Number(statusMatch[1]) : 200;
  const body = statusMatch
    ? stdout.slice(0, -statusMatch[0].length)
    : stdout;

  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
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

const [episodes, shows] = await Promise.all([
  readFile("./data/episodes.json", "utf8").then(JSON.parse),
  readFile("./data/shows.json", "utf8").then(JSON.parse),
]);

const asotEpisodes = episodes.filter(
  (episode) => episode.show === "asot",
);
const enrichedASOT = await mapWithConcurrency(
  asotEpisodes,
  4,
  (episode) => fetchASOTEpisode(episode.number, curlFetch),
);

const asotByNumber = new Map(
  enrichedASOT.filter(Boolean).map((episode) => [episode.number, episode]),
);
const asotTracklist = enrichedASOT.filter(Boolean).flatMap((episode) => episode.tracklist);

for (const episode of episodes) {
  if (episode.show === "asot") {
    const enriched = asotByNumber.get(episode.number);
    if (enriched) {
      const tracks = episode.tracklist.map(({ spotifyUrl, ...track }) => track);
      episode.tracklist = attachSpotifyUrls(tracks, enriched.tracklist);
    }
  } else {
    episode.tracklist = await Promise.all(
      episode.tracklist.map(async (track) => ({
        ...track,
        spotifyUrl:
          (await fetchSpotifyTrackUrl(track, curlFetch)) ??
          getSpotifySearchUrl(track),
      })),
    );
    episode.tracklist = attachSpotifyUrls(episode.tracklist, asotTracklist);
  }
}

const updatedAt = new Date().toISOString();
shows.updatedAt = updatedAt;
const stats = aggregateStats(episodes, updatedAt);

await Promise.all([
  writeFile("./data/episodes.json", `${JSON.stringify(episodes, null, 2)}\n`),
  writeFile("./data/shows.json", `${JSON.stringify(shows, null, 2)}\n`),
  writeFile("./data/stats.json", `${JSON.stringify(stats, null, 2)}\n`),
]);

console.log(
  `Enriched ${enrichedASOT.length} ASOT episodes and ${episodes.filter((episode) => episode.show === "abgt").length} ABGT episodes.`,
);
