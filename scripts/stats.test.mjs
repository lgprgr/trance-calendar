import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../stats.js", import.meta.url), "utf8");
const context = {};
vm.createContext(context);
vm.runInContext(source, context);
const stats = context.TranceStats;

test("single-show rankings use the selected counts even with merging off", () => {
  const rows = stats.applyFilters([
    { artist: "A", title: "First", plays: 9, perShow: { asot: 1, abgt: 8 } },
    { artist: "B", title: "Second", plays: 3, perShow: { asot: 3 } },
  ], { selectedShows: { asot: true }, mergeRemixes: false });
  assert.equal(rows[0].title, "Second");
  assert.equal(rows[1].plays, 1);
});

test("normalization retains non-Latin titles and folds accents for search", () => {
  assert.notEqual(stats.normalize("星"), stats.normalize("空"));
  assert.equal(stats.normalize("Café"), "cafe");
});

test("a merged title never opens the first remix by accident", () => {
  const tracks = ["A", "B"].map((mix) => ({
    artist: "Artist", title: `Song (${mix} Remix)`, plays: 1,
    shows: ["asot"], spotifyUrl: "https://open.spotify.com/track/" + mix,
  }));
  const [group] = stats.mergeRemixes(tracks);
  assert.equal(group.spotifyUrl, "https://open.spotify.com/search/Artist%20Song");
  assert.equal(group.variants[1].spotifyUrl, tracks[1].spotifyUrl);
});

test("isIdTrack hides full and partial IDs", () => {
  assert.equal(stats.isIdTrack({ artist: "Above & Beyond", title: "ID" }), true);
  assert.equal(
    stats.isIdTrack({ artist: "Artist", title: "Track ID #2" }),
    true,
  );
  assert.equal(stats.isIdTrack({ artist: "IDM Artist", title: "Track" }), false);
});

test("spotifyLinkHref opens exact tracks with the Spotify app URI", () => {
  assert.equal(
    stats.spotifyLinkHref("https://open.spotify.com/track/abc123"),
    "spotify:track:abc123",
  );
  assert.equal(
    stats.spotifyLinkHref("https://open.spotify.com/search/Artist%20Track"),
    "https://open.spotify.com/search/Artist%20Track",
  );
});

test("mergeRemixes combines matching artist and base title", () => {
  const tracks = [
    {
      artist: "Artist",
      title: "Track (DJ Remix)",
      plays: 2,
      shows: ["asot"],
      spotifyUrl: "https://open.spotify.com/track/abc123",
    },
    {
      artist: "Artist",
      title: "Track (Other Mix)",
      plays: 3,
      shows: ["abgt"],
      spotifyUrl: "https://open.spotify.com/search/Artist%20Track",
    },
    {
      artist: "Artist",
      title: "Track",
      plays: 1,
      shows: ["asot"],
      spotifyUrl: null,
    },
  ];

  const filtered = JSON.parse(
    JSON.stringify(stats.applyFilters(tracks, { mergeRemixes: true })),
  );

  assert.deepEqual(filtered, [
    {
      artist: "Artist",
      title: "Track",
      plays: 6,
      shows: ["asot", "abgt"],
      perShow: { asot: 3, abgt: 3 },
      spotifyUrl: "https://open.spotify.com/search/Artist%20Track",
      variants: [
        {
          title: "Track (DJ Remix)",
          plays: 2,
          spotifyUrl: "https://open.spotify.com/track/abc123",
        },
        {
          title: "Track (Other Mix)",
          plays: 3,
          spotifyUrl: "https://open.spotify.com/search/Artist%20Track",
        },
        { title: "Track", plays: 1, spotifyUrl: null },
      ],
    },
  ]);
});

test("applyFilters hides tracks with one total play", () => {
  const tracks = [
    { artist: "Artist", title: "One", plays: 1, shows: ["asot"] },
    { artist: "Artist", title: "Two", plays: 2, shows: ["asot"] },
  ];

  assert.deepEqual(
    stats.applyFilters(tracks, { hideSingles: true }).map((track) => track.title),
    ["Two"],
  );
});

test("show selection is projected before remix merging", () => {
  const tracks = [
    {
      artist: "Artist",
      title: "Track (DJ Remix)",
      plays: 3,
      shows: ["asot", "abgt"],
      perShow: { asot: 2, abgt: 1 },
    },
    {
      artist: "Artist",
      title: "Track (Other Mix)",
      plays: 2,
      shows: ["asot", "abgt"],
      perShow: { asot: 1, abgt: 1 },
    },
  ];

  const filtered = JSON.parse(
    JSON.stringify(
      stats.applyFilters(tracks, {
        selectedShows: { asot: true, abgt: false },
        mergeRemixes: true,
      }),
    ),
  );

  assert.equal(filtered[0].plays, 3);
  assert.deepEqual(filtered[0].perShow, { asot: 3 });
  assert.deepEqual(filtered[0].shows, ["asot"]);
});

test("applyFilters keeps exact entries unless remix merging is enabled", () => {
  const tracks = [
    { artist: "Artist", title: "Track (DJ Remix)", plays: 2, shows: ["asot"] },
    { artist: "Artist", title: "Track", plays: 1, shows: ["asot"] },
  ];

  assert.equal(
    stats.applyFilters(tracks, { mergeRemixes: false }).length,
    2,
  );
});
