import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateStats,
  attachSpotifyUrls,
  getSpotifySearchUrl,
  parseABGTTracklist,
  parseSpotifyTracklist,
  parseTracklist,
} from "./update-data.mjs";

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
