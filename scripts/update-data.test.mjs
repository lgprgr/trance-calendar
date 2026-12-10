import test from "node:test";
import assert from "node:assert/strict";
import { aggregateStats, parseTracklist } from "./update-data.mjs";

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
        tracklist: [{ artist: "Artist", title: "Track", label: "" }],
      },
      {
        show: "abgt",
        number: 2,
        date: "2027-01-08",
        tracklist: [{ artist: "Artist", title: "Track", label: "" }],
      },
    ],
    "2027-01-08T00:00:00Z",
  );

  assert.equal(stats.years["2027"].totalEpisodes, 2);
  assert.equal(stats.years["2027"].tracks[0].plays, 2);
  assert.deepEqual(stats.years["2027"].tracks[0].shows, ["asot", "abgt"]);
});
