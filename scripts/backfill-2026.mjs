import { readFile, writeFile } from "node:fs/promises";
import {
  aggregateStats,
  fetchABGTEpisode,
  fetchASOTEpisode,
} from "./update-data.mjs";

const ASOT_EPISODES = Array.from({ length: 10 }, (_, index) => 1297 + index);
const ABGT_EPISODES = [697, 698, 699, 700, 701, 702, 703, 704, 705, 706];

const [shows, existingEpisodes] = await Promise.all([
  readFile("./data/shows.json", "utf8").then(JSON.parse),
  readFile("./data/episodes.json", "utf8").then(JSON.parse),
]);

const [asotEpisodes, abgtEpisodes] = await Promise.all([
  Promise.all(ASOT_EPISODES.map((number) => fetchASOTEpisode(number))),
  Promise.all(ABGT_EPISODES.map((number) => fetchABGTEpisode(number))),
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
