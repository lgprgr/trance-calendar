import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const ASOT_HOME = "https://www.astateoftrance.com/home/";
const TRACK_MARKERS = [
  "PROGRESSIVE PICK:",
  "TUNE OF THE WEEK:",
  "TRENDING TRACK:",
  "FUTURE FAVORITE:",
  "SERVICE FOR DREAMERS:",
  "EXCLUSIVE PREMIERE:",
];

function decodeHtml(value) {
  const entities = {
    amp: "&",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    rsquo: "’",
    lsquo: "‘",
    rdquo: "”",
    ldquo: "“",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, entity) => {
    if (entity[0] === "#") {
      const hex = entity[1]?.toLowerCase() === "x";
      const number = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isNaN(number) ? _ : String.fromCodePoint(number);
    }
    return entities[entity.toLowerCase()] ?? _;
  });
}

function cleanHtml(value) {
  return decodeHtml(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

export function parseTracklist(html) {
  const items = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((match) => cleanHtml(match[1]))
    .filter((item) => /^\d+\.\s/.test(item) || item.includes(" – "));

  return items.map((item) => {
    let text = item.replace(/^\d+\.\s*/, "");
    for (const marker of TRACK_MARKERS) {
      text = text.replace(new RegExp(`^${marker}\\s*`, "i"), "");
    }

    const labelMatch = text.match(/\[([^\]]+)\]\s*$/);
    const label = labelMatch?.[1]?.trim() ?? "";
    text = text.replace(/\s*\[[^\]]+\]\s*$/, "").trim();

    const separator = text.indexOf(" – ");
    const artist = (separator === -1 ? text : text.slice(0, separator)).trim();
    const title = (separator === -1 ? "" : text.slice(separator + 3)).trim();

    return { artist, title: title || artist, label };
  });
}

function normalizeTrack(track) {
  return `${track.artist} – ${track.title}`
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function aggregateStats(episodes, updatedAt) {
  const byYear = {};

  for (const episode of episodes) {
    const year = episode.date.slice(0, 4);
    byYear[year] ??= { totalEpisodes: 0, totalTrackplays: 0, tracks: [] };
    const yearData = byYear[year];
    yearData.totalEpisodes += 1;
    yearData.totalTrackplays += episode.tracklist.length;

    for (const track of episode.tracklist) {
      const key = normalizeTrack(track);
      let entry = yearData.tracks.find((item) => item.key === key);
      if (!entry) {
        entry = {
          key,
          artist: track.artist,
          title: track.title,
          plays: 0,
          shows: [],
          beatportRank: null,
          spotifyPopularity: null,
        };
        yearData.tracks.push(entry);
      }
      entry.plays += 1;
      if (!entry.shows.includes(episode.show)) entry.shows.push(episode.show);
    }
  }

  for (const yearData of Object.values(byYear)) {
    yearData.tracks = yearData.tracks
      .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title))
      .map(({ key, ...track }) => track);
  }

  for (const year of ["2027", "2026"]) {
    byYear[year] ??= { totalEpisodes: 0, totalTrackplays: 0, tracks: [] };
  }

  return { updatedAt, years: byYear };
}

function nextThursday(date) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + ((4 - result.getUTCDay() + 7) % 7 || 7));
  return result.toISOString().slice(0, 10);
}

export async function updateData({ fetchImpl = fetch, now = new Date() } = {}) {
  const homeResponse = await fetchImpl(ASOT_HOME);
  if (!homeResponse.ok) throw new Error(`ASOT home returned ${homeResponse.status}`);
  const homeHtml = await homeResponse.text();
  const latestMatch = [...homeHtml.matchAll(/listen-now-asot-(\d+)/gi)]
    .map((match) => Number(match[1]))
    .sort((a, b) => b - a)[0];

  if (!latestMatch) throw new Error("Could not find a current ASOT episode.");

  const episodeUrl = `https://www.astateoftrance.com/listen-now-asot-${latestMatch}/`;
  const episodeResponse = await fetchImpl(episodeUrl);
  if (!episodeResponse.ok) throw new Error(`ASOT episode returned ${episodeResponse.status}`);
  const episodeHtml = await episodeResponse.text();
  const tracklist = parseTracklist(episodeHtml);
  if (!tracklist.length) throw new Error(`No tracklist found for ASOT ${latestMatch}.`);

  const updatedAt = now.toISOString();
  const [shows, episodes] = await Promise.all([
    readFile("./data/shows.json", "utf8").then(JSON.parse),
    readFile("./data/episodes.json", "utf8").then(JSON.parse),
  ]);

  const asot = shows.shows.find((show) => show.id === "asot");
  const episodeDate = now.toISOString().slice(0, 10);
  const episode = {
    show: "asot",
    number: latestMatch,
    date: episodeDate,
    tracklist,
  };

  const existingIndex = episodes.findIndex(
    (item) => item.show === "asot" && item.number === latestMatch,
  );
  if (existingIndex === -1) episodes.push(episode);
  else episodes[existingIndex] = episode;

  asot.latestEpisode = {
    number: latestMatch,
    title: `A State of Trance ${latestMatch}`,
    date: episodeDate,
    tracklist,
  };
  asot.nextEpisode = {
    number: latestMatch + 1,
    title: `A State of Trance ${latestMatch + 1}`,
    date: nextThursday(now),
  };
  shows.updatedAt = updatedAt;

  const stats = aggregateStats(episodes, updatedAt);
  await Promise.all([
    writeFile("./data/shows.json", `${JSON.stringify(shows, null, 2)}\n`),
    writeFile("./data/episodes.json", `${JSON.stringify(episodes, null, 2)}\n`),
    writeFile("./data/stats.json", `${JSON.stringify(stats, null, 2)}\n`),
  ]);

  return { number: latestMatch, tracks: tracklist.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  updateData()
    .then((result) => console.log(`Updated ASOT ${result.number}: ${result.tracks} tracks.`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
