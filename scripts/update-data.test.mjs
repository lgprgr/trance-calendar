import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceSchedule,
  aggregateStats,
  attachSpotifyUrls,
  collectEpisodes,
  fetchNextABGTEpisode,
  getSpotifySearchUrl,
  parseABGTFeed,
  parseASOTArchive,
  parseABGTTracklist,
  parseSpotifyTracklist,
  parseTracklist,
} from "./update-data.mjs";

function asotSchedule() {
  return {
    id: "asot",
    name: "A State of Trance",
    latestEpisode: { number: 1306, date: "2026-12-03" },
    nextEpisode: { number: 1307, date: "2026-12-10" },
  };
}

test("a historical backfill cannot roll back the current schedule", () => {
  const show = asotSchedule();
  advanceSchedule(show, { number: 1307, date: "2026-12-10" });
  advanceSchedule(show, { number: 1306, date: "2026-12-03" });
  assert.equal(show.latestEpisode.number, 1307);
  assert.equal(show.nextEpisode.number, 1308);
});

const archive = `<h1>A State of Trance Episode 1307</h1>
  <li class="track-1"><span class="tag">Tune of the Week:</span>
  <strong>Artist &amp; Guest</strong> - Title <span class="label">[Label]</span>
  <a href="#track-1">Jump</a></li>`;

function mockASOT(url) {
  if (url.endsWith("/listen-now-asot-1307/")) return new Response("", { status: 404 });
  if (url.includes("/feeds/")) {
    return new Response(`<entry><title>A State of Trance Episode 1307 - Guest Mix</title>
      <published>2026-12-10T21:08:31+00:00</published></entry>`);
  }
  if (url.endsWith("/ASOT/1307")) return new Response(archive);
  throw new Error(`Unexpected URL ${url}`);
}

test("a delayed ASOT post can be reconciled without counting tracks twice", async (t) => {
  t.mock.method(console, "warn", () => {});
  const show = asotSchedule();
  const shows = { shows: [show] };
  const episodes = [];
  const first = await collectEpisodes(shows, episodes, "2026-12-11", mockASOT);
  assert.equal(first.changed, true);
  assert.equal(show.latestEpisode.number, 1307);
  assert.equal(show.nextEpisode.date, "2026-12-17");
  assert.equal(episodes[0].provisional, true);
  assert.equal(episodes[0].tracklist[0].artist, "Artist & Guest");
  assert.equal(episodes[0].tracklist[0].title, "Title");
  assert.equal(episodes[0].tracklist[0].label, "Label");

  const retry = await collectEpisodes(shows, episodes, "2026-12-12", mockASOT);
  assert.equal(retry.changed, false);
  assert.equal(episodes.length, 1);

  const official = () => new Response(`<title>Listen Now: ASOT 1307</title>
    {"datePublished":"2026-12-17T15:00:00Z"}
    <li>1. Artist – Official title [Label]</li>`);
  const final = await collectEpisodes(shows, episodes, "2026-12-17", official);
  assert.equal(final.changed, true);
  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].date, "2026-12-10");
  assert.equal(episodes[0].provisional, undefined);
  assert.equal(show.latestEpisode.number, 1307);
  const stats = aggregateStats(episodes, "2026-12-17").years["2026"];
  assert.equal(stats.totalTrackplays, 1);
  assert.equal(stats.tracks[0].title, "Official title");
});

test("rejects placeholders, other episodes and broken archive sequences", () => {
  assert.deepEqual(parseASOTArchive(archive, 1308), []);
  assert.deepEqual(parseASOTArchive(archive.split("<li")[0], 1307), []);
  assert.deepEqual(parseASOTArchive(archive.replace("track-1", "track-3"), 1307), []);
});

test("a missing ASOT source leaves the schedule intact and allows ABGT to advance", async (t) => {
  t.mock.method(console, "warn", () => {});
  const asot = asotSchedule();
  const abgt = {
    id: "abgt",
    name: "Group Therapy",
    latestEpisode: { number: 706, date: "2026-12-04" },
    nextEpisode: { number: 707, date: "2026-12-11" },
  };
  const episodes = [];
  const result = await collectEpisodes({ shows: [asot, abgt] }, episodes, "2026-12-12", (url) => {
    if (url.includes("youtube.com/feeds/")) {
      return new Response(`<entry><title>Group Therapy 707 with Above &amp; Beyond</title>
        <published>2026-12-11T21:00:00Z</published>
        <media:description>00:00:05 Artist - Track</media:description></entry>`);
    }
    return new Response("", { status: 404 });
  });
  assert.deepEqual(asot, asotSchedule());
  assert.match(result.summary[0], /1307 pending/);
  assert.equal(abgt.latestEpisode.number, 707);
  assert.equal(abgt.nextEpisode.date, "2026-12-18");
  assert.equal(episodes.length, 1);
});

test("catch-up checks each due episode in order and stops before future episodes", async () => {
  const show = asotSchedule();
  const episodes = [];
  const requests = [];
  const fetchImpl = (url) => {
    requests.push(url);
    const number = url.match(/asot-(\d+)/)[1];
    return new Response(`<title>ASOT ${number}</title><li>1. A – B</li>`);
  };
  await collectEpisodes({ shows: [show] }, episodes, "2026-12-22", fetchImpl);
  assert.deepEqual(episodes.map((row) => row.number), [1307, 1308]);
  assert.equal(show.nextEpisode.date, "2026-12-24");
  assert.equal(requests.length, 2);
});

test("parseTracklist extracts numbered tracks and labels", () => {
  const html = `
    <ol>
      <li>1. TUNE OF THE WEEK: Artist – Track Name [Label]</li>
      <li>2. Other Artist – Other Track</li>
    </ol>
  `;

  assert.deepEqual(parseTracklist(html), [
    { artist: "Artist", title: "Track Name", label: "Label" },
    { artist: "Other Artist", title: "Other Track", label: "" },
  ]);
});

test("parseSpotifyTracklist reads embedded Spotify track data", () => {
  const html = `
    <script id="__NEXT_DATA__">
      {"props":{"pageProps":{"state":{"data":{"entity":{"trackList":[
        {"title":"Intro","subtitle":"Artist","uri":"spotify:track:abc123"}
      ]}}}}}}
    </script>
  `;

  assert.deepEqual(parseSpotifyTracklist(html), [
    {
      artist: "Artist",
      title: "Intro",
      label: "",
      spotifyUrl: "https://open.spotify.com/track/abc123",
    },
  ]);
});

test("attachSpotifyUrls matches ASOT titles and artists", () => {
  const tracklist = [
    {
      artist: "Young Parisians feat. Ben Lost",
      title: "Jump The Next Train (Omar Sherif Remix)",
      label: "",
    },
  ];
  const spotifyTracks = [
    {
      artist: "Young Parisians, Ben Lost, Omar Sherif",
      title: "Jump The Next Train (ASOT 1306) - Omar Sherif Remix",
      label: "",
      spotifyUrl: "https://open.spotify.com/track/abc123",
    },
  ];

  assert.equal(
    attachSpotifyUrls(tracklist, spotifyTracks)[0].spotifyUrl,
    "https://open.spotify.com/track/abc123",
  );
});

test("getSpotifySearchUrl creates a public fallback", () => {
  assert.equal(
    getSpotifySearchUrl({ artist: "Artist", title: "Track Name" }),
    "https://open.spotify.com/search/Artist%20Track%20Name",
  );
});

test("parseABGTTracklist handles timestamps and show markers", () => {
  const description = `
Tracklist:
00:00:00 Intro
00:00:31 Artist - Track (Label)
00:12:27 RECORD OF THE WEEK: Another Artist - Another Track (Another Label)
01:29:22 GUEST MIX: JAYTECH: Jaytech - Makes You Wonder (Anjunabeats)
`;

  assert.deepEqual(parseABGTTracklist(description), [
    { artist: "Artist", title: "Track", label: "Label" },
    {
      artist: "Another Artist",
      title: "Another Track",
      label: "Another Label",
    },
    {
      artist: "Jaytech",
      title: "Makes You Wonder",
      label: "Anjunabeats",
    },
  ]);
});

test("ABGT feed selects the requested full episode and decodes XML", () => {
  const feed = `<feed>
    <entry>
      <title>Group Therapy 7070 with Above &amp; Beyond</title>
      <published>2026-12-18T21:00:00Z</published>
      <media:description>00:00:05 Other - Track</media:description>
    </entry>
    <entry>
      <title>Group Therapy 707 with Above &amp; Beyond and Guest</title>
      <published>2026-12-11T21:05:19+00:00</published>
      <media:description>Tracklist:
00:00:00 Intro
00:00:30 Artist &amp; Guest - Track (Label)</media:description>
    </entry>
  </feed>`;
  assert.deepEqual(parseABGTFeed(feed, 707), {
    show: "abgt",
    number: 707,
    date: "2026-12-11",
    tracklist: [{ artist: "Artist & Guest", title: "Track", label: "Label" }],
  });
  assert.equal(parseABGTFeed(feed, 708), null);
});

function mockYouTube(watchHtml) {
  return async (url) => {
    if (url.includes("/feeds/")) return new Response("<feed/>");
    if (url.includes("/results?")) {
      return new Response(
        'var ytInitialData = {"videoId":"abc","title":{"runs":[{"text":"Group Therapy 707 with Above & Beyond"}]}};</script>',
      );
    }
    if (url.endsWith("/watch?v=abc")) return new Response(watchHtml);
    return new Response(null, { status: 404 });
  };
}

test("ABGT falls back to the video page's alternate metadata", async () => {
  const fetchImpl = mockYouTube(`<meta itemprop="datePublished" content="2026-12-11T21:05:19Z">
    {"attributedDescription":{"content":"Tracklist:\\n00:01:00 Artist - Track"}}`);
  const episode = await fetchNextABGTEpisode(707, fetchImpl);
  assert.equal(episode.date, "2026-12-11");
  assert.equal(episode.tracklist[0].title, "Track");
  assert.equal(episode.tracklist[0].spotifyUrl, getSpotifySearchUrl(episode.tracklist[0]));
});

test("missing YouTube metadata leaves ABGT pending so ASOT can proceed", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const episode = await fetchNextABGTEpisode(707, mockYouTube("<html></html>"));
  assert.equal(episode, null);
  assert.match(warnings.mock.calls[0].arguments[0], /YouTube metadata missing for ABGT 707/);
});

test("parseABGTTracklist handles live set timestamps", () => {
  const description = `
(00:00) Artist - Track (Label)
(05:23) Another Artist - Another Track
(01:03:30) Hour Artist - Hour Track
Encore
`;

  assert.deepEqual(parseABGTTracklist(description), [
    { artist: "Artist", title: "Track", label: "Label" },
    { artist: "Another Artist", title: "Another Track", label: "" },
    { artist: "Hour Artist", title: "Hour Track", label: "" },
  ]);
});

test("parseTracklist handles WordPress list items without visible numbering", () => {
  const html = `
    <ol class="wp-block-list">
      <li>Artist &#8211; Track [Label]</li>
    </ol>
  `;

  assert.deepEqual(parseTracklist(html), [
    { artist: "Artist", title: "Track", label: "Label" },
  ]);
});

test("aggregateStats normalizes and counts repeated tracks", () => {
  const stats = aggregateStats(
    [
      {
        show: "asot",
        number: 1,
        date: "2027-01-01",
        tracklist: [
          {
            artist: "Artist",
            title: "Track",
            label: "",
            spotifyUrl: "https://open.spotify.com/track/abc123",
          },
        ],
      },
      {
        show: "abgt",
        number: 2,
        date: "2027-01-08",
        tracklist: [
          {
            artist: "Artist",
            title: "Track",
            label: "",
            spotifyUrl: "https://open.spotify.com/search/Artist%20Track",
          },
        ],
      },
    ],
    "2027-01-08T00:00:00Z",
  );

  assert.equal(stats.years["2027"].totalEpisodes, 2);
  assert.equal(stats.years["2027"].tracks[0].plays, 2);
  assert.deepEqual(stats.years["2027"].tracks[0].shows, ["asot", "abgt"]);
  assert.deepEqual(stats.years["2027"].tracks[0].perShow, {
    asot: 1,
    abgt: 1,
  });
  assert.equal(
    stats.years["2027"].tracks[0].spotifyUrl,
    "https://open.spotify.com/track/abc123",
  );
});
