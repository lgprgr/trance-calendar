import { appendFile, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const ARMIN_FEED =
  "https://www.youtube.com/feeds/videos.xml?channel_id=UCu5jfQcpRLm9xhmlSd5S8xw";
const ABGT_FEED =
  "https://www.youtube.com/feeds/videos.xml?channel_id=UCVE-ybBDg3UHSUylEVdPAsw";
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

export function parseABGTTracklist(description) {
  const tracklistStart = description.indexOf("Tracklist:");
  const source = tracklistStart === -1
    ? description
    : description.slice(tracklistStart + "Tracklist:".length);

  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) =>
      /^\d{2}:\d{2}:\d{2}\s/.test(line) ||
      /^\(\d{2}:\d{2}(?::\d{2})?\)\s/.test(line),
    );

  return lines
    .map((line) =>
      line.replace(
        /^(?:\d{2}:\d{2}:\d{2}|\(\d{2}:\d{2}(?::\d{2})?\))\s*/,
        "",
      ),
    )
    .filter((line) => !/^Intro(?:\s|$)/i.test(line))
    .map((line) => {
      line = line.replace(
        /^(?:RECORD OF THE WEEK:|PUSH THE BUTTON:|FLASHBACK:|GUEST MIX:[^:]+:)\s*/i,
        "",
      );

      const labelMatch = line.match(/\(([^()]*)\)\s*$/);
      const label = labelMatch?.[1]?.trim() ?? "";
      line = line.replace(/\s*\([^()]*\)\s*$/, "").trim();

      const separator = line.indexOf(" - ");
      const artist = (separator === -1 ? line : line.slice(0, separator)).trim();
      const title = (separator === -1 ? "" : line.slice(separator + 3)).trim();

      return { artist, title: title || artist, label };
    })
    .filter((track) => track.artist && track.title);
}

export function parseSpotifyTracklist(html) {
  const match = html.match(
    /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
  );
  if (!match) return [];

  const data = JSON.parse(match[1]);
  const tracks = data?.props?.pageProps?.state?.data?.entity?.trackList ?? [];
  return tracks.map((track) => ({
    artist: track.subtitle ?? "",
    title: track.title ?? "",
    label: "",
    spotifyUrl: track.uri?.startsWith("spotify:track:")
      ? `https://open.spotify.com/track/${track.uri.slice("spotify:track:".length)}`
      : null,
  }));
}

function normalizeMatchText(value) {
  return String(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function spotifyArtistKey(value) {
  const firstArtist = String(value).split(
    /(?:\s+(?:feat\.?|x|&|pres\.?|vs\.?)\s+|,\s+)/i,
  )[0];
  return normalizeMatchText(firstArtist);
}

function spotifyTitleKey(value) {
  let title = String(value)
    .replace(/\s*\(ASOT\s+\d+\)/i, "")
    .replace(/\s+-\s+.*$/, "")
    .replace(
      /\s*\([^)]*(?:remix|rework|edit|mix|vip|bootleg|dub)[^)]*\)\s*$/i,
      "",
    )
    .replace(/\s*\([^)]*\)\s*$/, "");
  return normalizeMatchText(title);
}

function spotifyTrackKey(track) {
  return `${spotifyArtistKey(track.artist)}|${spotifyTitleKey(track.title)}`;
}

export function attachSpotifyUrls(tracklist, spotifyTracks) {
  const spotifyByKey = new Map();
  spotifyTracks.forEach((track) => {
    const key = spotifyTrackKey(track);
    if (track.spotifyUrl && !spotifyByKey.has(key)) {
      spotifyByKey.set(key, track.spotifyUrl);
    }
  });

  return tracklist.map((track) => {
    const spotifyUrl = spotifyByKey.get(spotifyTrackKey(track));
    return spotifyUrl ? { ...track, spotifyUrl } : track;
  });
}

export function getSpotifySearchUrl(track) {
  return `https://open.spotify.com/search/${encodeURIComponent(
    `${track.artist} ${track.title}`,
  )}`;
}

let spotifyAccessToken;
let spotifyTokenExpiresAt = 0;

async function getSpotifyAccessToken(fetchImpl) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  if (spotifyAccessToken && Date.now() < spotifyTokenExpiresAt) {
    return spotifyAccessToken;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetchImpl("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) return null;

  const data = await response.json();
  spotifyAccessToken = data.access_token;
  spotifyTokenExpiresAt = Date.now() + (data.expires_in - 60) * 1000;
  return spotifyAccessToken;
}

export async function fetchSpotifyTrackUrl(track, fetchImpl = fetch) {
  const token = await getSpotifyAccessToken(fetchImpl);
  if (!token) return null;

  const query = encodeURIComponent(`${track.artist} ${track.title}`);
  const response = await fetchImpl(
    `https://api.spotify.com/v1/search?q=${query}&type=track&limit=5`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) return null;

  const data = await response.json();
  const expectedKey = spotifyTrackKey(track);
  const match = (data.tracks?.items ?? []).find((item) => {
    const itemKey = spotifyTrackKey({
      artist: item.artists?.map((artist) => artist.name).join(", ") ?? "",
      title: item.name ?? "",
    });
    return itemKey === expectedKey;
  });

  return match?.external_urls?.spotify ?? null;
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
          perShow: {},
          spotifyUrl: track.spotifyUrl ?? null,
        };
        yearData.tracks.push(entry);
      }
      entry.plays += 1;
      if (!entry.shows.includes(episode.show)) entry.shows.push(episode.show);
      entry.perShow[episode.show] = (entry.perShow[episode.show] ?? 0) + 1;
      if (
        track.spotifyUrl &&
        (!entry.spotifyUrl ||
          entry.spotifyUrl.includes("/search/") &&
            track.spotifyUrl.includes("/track/"))
      ) {
        entry.spotifyUrl = track.spotifyUrl;
      }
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

function previousThursday(date) {
  const result = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() - ((result.getUTCDay() + 3) % 7));
  return result.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function extractYouTubeInitialData(html) {
  const match = html.match(/(?:var )?ytInitialData\s*=\s*(\{.+?\});<\/script>/);
  if (!match) throw new Error("YouTube initial data was not found.");
  return JSON.parse(match[1]);
}

function findYouTubeVideo(data, episodeNumber) {
  const stack = [data];

  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object") continue;

    if (typeof value.videoId === "string") {
      const title = value.title?.runs?.map((run) => run.text).join("") ?? "";
      if (
        title.startsWith(`Group Therapy ${episodeNumber} with Above & Beyond`) ||
        title.startsWith(`Above & Beyond: Group Therapy ${episodeNumber} live at`)
      ) {
        return value.videoId;
      }
    }

    for (const nested of Object.values(value)) {
      if (nested && typeof nested === "object") stack.push(nested);
    }
  }

  throw new Error(`Could not find Group Therapy ${episodeNumber} on YouTube.`);
}

export async function fetchASOTEpisode(
  number,
  fetchImpl = fetch,
  { airDate, requireOfficial = false } = {},
) {
  const response = await fetchImpl(
    `https://www.astateoftrance.com/listen-now-asot-${number}/`,
  );
  if (!response.ok) throw new Error(`ASOT ${number} returned ${response.status}`);

  const html = await response.text();
  const pageTitle = cleanHtml(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  if (requireOfficial && !new RegExp(`\\bASOT\\s+${number}\\b`, "i").test(pageTitle)) {
    throw new Error(`Unexpected page for ASOT ${number}.`);
  }
  let tracklist = parseTracklist(html);
  // Spotify albums can include spoken segments and bonus tracks.
  if (requireOfficial && !tracklist.length) {
    throw new Error(`No official tracklist found for ASOT ${number}.`);
  }
  let spotifyTracks = [];
  const spotifyMatch = html.match(
    /open\.spotify\.com\/embed\/album\/([A-Za-z0-9]+)/,
  );

  if (spotifyMatch) {
    try {
      const spotifyResponse = await fetchImpl(
        `https://open.spotify.com/embed/album/${spotifyMatch[1]}`,
      );
      if (!spotifyResponse.ok) throw new Error(`HTTP ${spotifyResponse.status}`);
      spotifyTracks = parseSpotifyTracklist(await spotifyResponse.text());
    } catch (error) {
      console.warn(`Spotify embed for ASOT ${number} unavailable. ${error.message}`);
    }
  }

  if (!tracklist.length) {
    if (!spotifyTracks.length) {
      throw new Error(`No tracklist found for ASOT ${number}.`);
    }
    tracklist = spotifyTracks;
  } else {
    tracklist = attachSpotifyUrls(tracklist, spotifyTracks);
  }
  const publishedMatch = html.match(/"datePublished":"([^"]+)"/);
  if (!airDate && !publishedMatch) {
    throw new Error(`No publication date found for ASOT ${number}.`);
  }

  return {
    show: "asot",
    number,
    date: airDate ?? previousThursday(publishedMatch[1]),
    tracklist,
  };
}

function* matchingUploads(xml, episodeTitle) {
  for (const [entry] of xml.matchAll(/<entry\b[^>]*>[\s\S]*?<\/entry>/g)) {
    const title = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    if (!title || !episodeTitle.test(decodeHtml(title).trim())) continue;

    const date = entry.match(/<published>(\d{4}-\d{2}-\d{2})T/)?.[1];
    if (date) yield { entry, date };
  }
}

export function parseASOTArchive(html, number) {
  const heading = html.match(/<h1>(.*?)<\/h1>/i)?.[1];
  if (heading !== `A State of Trance Episode ${number}`) return [];

  const tracks = [];
  for (const [, index, row] of html.matchAll(/<li class="track-(\d+)">([\s\S]*?)<\/li>/g)) {
    const match = row.match(/<strong>(.*?)<\/strong>\s*-\s*([\s\S]*?)(?:<span class="label">|<a |$)/);
    if (!match || Number(index) !== tracks.length + 1) return [];
    const artist = cleanHtml(match[1]);
    const title = cleanHtml(match[2]);
    if (!artist || !title) return [];
    const label = row.match(/<span class="label">\[(.*?)\]<\/span>/)?.[1] ?? "";
    tracks.push({ artist, title, label: cleanHtml(label) });
  }
  return tracks;
}

async function fetchNextASOT({ number, date }, fetchImpl) {
  try {
    // The article can appear a week or more after the broadcast.
    return await fetchASOTEpisode(number, fetchImpl, {
      airDate: date,
      requireOfficial: true,
    });
  } catch (error) {
    console.warn(`Official ASOT tracklist unavailable. ${error.message}`);
  }

  // The archive can have placeholder pages. Require a matching official broadcast.
  const feed = await fetchImpl(ARMIN_FEED);
  if (!feed.ok) throw new Error(`Armin's YouTube feed returned ${feed.status}.`);
  const title = new RegExp(`^A State of Trance Episode ${number}\\b`, "i");
  const [upload] = matchingUploads(await feed.text(), title);
  if (!upload || upload.date !== date) return null;

  const archive = await fetchImpl(`https://miroppb.com/ASOT/${number}`);
  if (!archive.ok) throw new Error(`ASOT archive returned ${archive.status}.`);
  const tracklist = parseASOTArchive(await archive.text(), number);
  if (!tracklist.length) return null;
  for (const track of tracklist) track.spotifyUrl = getSpotifySearchUrl(track);
  return { show: "asot", number, date, tracklist, provisional: true };
}

export function parseABGTFeed(xml, number) {
  const episodeTitle = new RegExp(
    "^Group Therapy " + number + " with Above & Beyond\\b",
    "i",
  );
  for (const { entry, date } of matchingUploads(xml, episodeTitle)) {
    const description = entry.match(
      /<media:description>([\s\S]*?)<\/media:description>/,
    )?.[1];
    if (!description) continue;

    const tracklist = parseABGTTracklist(decodeHtml(description));
    if (tracklist.length) return { show: "abgt", number, date, tracklist };
  }
  return null;
}

async function addABGTSpotifyLinks(episode, fetchImpl) {
  const tracklist = await Promise.all(
    episode.tracklist.map(async (track) => {
      const exact = await fetchSpotifyTrackUrl(track, fetchImpl).catch(() => null);
      return { ...track, spotifyUrl: exact ?? getSpotifySearchUrl(track) };
    }),
  );
  return { ...episode, tracklist };
}

async function fetchABGTVideo(number, fetchImpl) {
  const query = encodeURIComponent(`Above & Beyond Group Therapy ${number}`);
  const searchResponse = await fetchImpl(
    `https://www.youtube.com/results?search_query=${query}`,
    { headers: { "User-Agent": "Mozilla/5.0" } },
  );
  if (!searchResponse.ok) {
    throw new Error(`YouTube search for ABGT ${number} returned ${searchResponse.status}`);
  }

  const searchHtml = await searchResponse.text();
  const videoId = findYouTubeVideo(extractYouTubeInitialData(searchHtml), number);
  const watchResponse = await fetchImpl(`https://www.youtube.com/watch?v=${videoId}`, {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!watchResponse.ok) {
    throw new Error(`YouTube ABGT ${number} returned ${watchResponse.status}`);
  }

  const watchHtml = await watchResponse.text();
  const descriptionMatch =
    watchHtml.match(/"shortDescription":"((?:[^"\\]|\\.)+)"/) ??
    watchHtml.match(/"attributedDescription":\{"content":"((?:[^"\\]|\\.)+)"/);
  const dateMatch =
    watchHtml.match(/"publishDate":"(\d{4}-\d{2}-\d{2})/) ??
    watchHtml.match(/itemprop="datePublished" content="(\d{4}-\d{2}-\d{2})/);
  if (!descriptionMatch || !dateMatch) {
    throw new Error(`YouTube metadata missing for ABGT ${number}.`);
  }

  const description = JSON.parse(`"${descriptionMatch[1]}"`);
  const tracklist = parseABGTTracklist(description);
  if (!tracklist.length) throw new Error(`No tracklist found for ABGT ${number}.`);

  return { show: "abgt", number, date: dateMatch[1], tracklist };
}

export async function fetchABGTEpisode(number, fetchImpl = fetch) {
  const episode = await fetchABGTVideo(number, fetchImpl);
  return addABGTSpotifyLinks(episode, fetchImpl);
}

export async function fetchNextABGTEpisode(number, fetchImpl = fetch) {
  // The channel feed includes tracklists for recent uploads only.
  let episode;
  try {
    const response = await fetchImpl(ABGT_FEED, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`YouTube feed returned ${response.status}.`);
    episode = parseABGTFeed(await response.text(), number);
  } catch (error) {
    console.warn(`ABGT ${number} feed unavailable. ${error.message}`);
  }
  if (!episode) {
    try {
      episode = await fetchABGTVideo(number, fetchImpl);
    } catch (error) {
      console.warn(`::warning::Skipping ABGT ${number} this run. ${error.message}`);
      return null;
    }
  }
  return addABGTSpotifyLinks(episode, fetchImpl);
}

export function advanceSchedule(show, episode) {
  const { number, date } = episode;
  if (show.latestEpisode.number >= number) return;
  show.latestEpisode = { number, title: `${show.name} ${number}`, date };
  show.nextEpisode = {
    number: number + 1,
    title: `${show.name} ${number + 1}`,
    date: addDays(date, 7),
  };
}

// Keep discovery and reconciliation separate from writing the published files.
export async function collectEpisodes(shows, episodes, today, fetchImpl) {
  const summary = [];
  let changed = false;

  for (const [index, stored] of episodes.entries()) {
    if (stored.show !== "asot" || !stored.provisional) continue;
    try {
      const official = await fetchASOTEpisode(stored.number, fetchImpl, {
        airDate: stored.date,
        requireOfficial: true,
      });
      episodes[index] = official;
      changed = true;
      summary.push(
        `ASOT ${stored.number} now has ${official.tracklist.length} official tracks.`,
      );
    } catch (error) {
      summary.push(`ASOT ${stored.number} still uses the provisional list. ${error.message}`);
    }
  }

  for (const show of shows.shows) {
    const name = show.id.toUpperCase();
    if (show.nextEpisode.date > today) {
      summary.push(
        `${name} is current through ${show.latestEpisode.number}. Next due ${show.nextEpisode.date}.`,
      );
      continue;
    }

    while (show.nextEpisode.date <= today) {
      const next = show.nextEpisode;
      if (next.number !== show.latestEpisode.number + 1) {
        throw new Error(`Inconsistent ${name} schedule at episode ${next.number}.`);
      }
      let episode;
      try {
        episode = show.id === "asot"
          ? await fetchNextASOT(next, fetchImpl)
          : await fetchNextABGTEpisode(next.number, fetchImpl);
      } catch (error) {
        console.warn(`::warning::${name} ${next.number} unavailable. ${error.message}`);
      }
      if (!episode || episode.date > today || episode.date <= show.latestEpisode.date) {
        const pending = `${name} ${next.number} pending. Latest saved episode is ${show.latestEpisode.number}.`;
        console.warn(`::warning::${pending}`);
        summary.push(pending);
        break;
      }

      if (episode.show === "abgt") {
        const asotTracks = episodes
          .filter((item) => item.show === "asot")
          .flatMap((item) => item.tracklist)
          .filter((track) => track.spotifyUrl?.includes("/track/"));
        episode.tracklist = attachSpotifyUrls(episode.tracklist, asotTracks);
      }
      const existing = episodes.findIndex(
        (item) => item.show === show.id && item.number === episode.number,
      );
      if (existing === -1) episodes.push(episode);
      else episodes[existing] = episode;
      changed = true;
      advanceSchedule(show, episode);
      const source = episode.provisional ? " (provisional, MiroPPB)" : "";
      summary.push(`${name} ${episode.number} added with ${episode.tracklist.length} tracks${source}.`);
    }
  }
  return { changed, summary };
}

export async function updateData({ fetchImpl = fetch, now = new Date() } = {}) {
  const updatedAt = now.toISOString();
  const [shows, episodes] = await Promise.all([
    readFile("./data/shows.json", "utf8").then(JSON.parse),
    readFile("./data/episodes.json", "utf8").then(JSON.parse),
  ]);
  const result = await collectEpisodes(
    shows,
    episodes,
    updatedAt.slice(0, 10),
    (url, options) => fetchImpl(url, { signal: AbortSignal.timeout(20000), ...options }),
  );
  if (!result.changed) return result;

  shows.updatedAt = updatedAt;
  const stats = aggregateStats(episodes, updatedAt);
  await Promise.all([
    writeFile("./data/shows.json", `${JSON.stringify(shows, null, 2)}\n`),
    writeFile("./data/episodes.json", `${JSON.stringify(episodes, null, 2)}\n`),
    writeFile("./data/stats.json", `${JSON.stringify(stats, null, 2)}\n`),
  ]);

  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { summary } = await updateData();
  const report = summary.map((line) => `- ${line}\n`).join("");
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
  }
}
