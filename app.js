const state = {
  year: "2027",
  show: "all",
  query: "",
};

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

function relativeDate(value) {
  const target = new Date(`${value}T12:00:00Z`);
  const diff = Math.ceil((target - new Date()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1) return `In ${diff} days`;
  return "Date passed";
}

function renderHero(shows) {
  const latest = shows.shows
    .filter((show) => show.latestEpisode)
    .sort((a, b) => b.latestEpisode.date.localeCompare(a.latestEpisode.date))[0];
  const episode = latest.latestEpisode;

  $("#hero-episode").innerHTML = `
    <span>${escapeHtml(latest.name)} · Episode ${episode.number}</span>
    <strong>${escapeHtml(episode.title)}</strong>
  `;
  $("#hero-date").textContent = formatDate(episode.date);
  $("#hero-count").textContent = `${episode.tracklist.length} tracks`;
}

function renderShows(shows) {
  $("#show-grid").innerHTML = shows.shows
    .map((show) => {
      const next = show.nextEpisode;
      const latest = show.latestEpisode;
      return `
        <article class="show-card ${show.id}">
          <h3>${escapeHtml(show.name)}</h3>
          <p class="host">with ${escapeHtml(show.host)}</p>
          <span class="next-label">Next episode · ${relativeDate(next.date)}</span>
          <p class="next-title">${escapeHtml(next.title)}</p>
          <div class="episode-data">
            <span>${escapeHtml(formatDate(next.date))}</span>
            <span>Episode ${next.number} · ${escapeHtml(show.cadence)}</span>
          </div>
          <div class="episode-data">
            <span>Latest: ${escapeHtml(latest.title)}</span>
            <span>${latest.tracklist.length} tracks</span>
          </div>
        </article>
      `;
    })
    .join("");

  $("#data-status").textContent =
    `Data refreshed ${formatDate(shows.updatedAt.slice(0, 10))}`;
}

function renderTracklist(shows) {
  const asot = shows.shows.find((show) => show.id === "asot");
  const episode = asot.latestEpisode;

  $("#tracklist-title").textContent = `${episode.title} · ${episode.number}`;
  $("#tracklist-meta").innerHTML =
    `${escapeHtml(formatDate(episode.date))}<br>${episode.tracklist.length} tracks`;

  $("#tracklist-content").innerHTML = episode.tracklist
    .map(
      (track, index) => `
        <article class="track-row">
          <span class="track-number">${String(index + 1).padStart(2, "0")}</span>
          <div>
            <span class="track-title">${escapeHtml(track.title)}</span>
            <span class="track-artist">${escapeHtml(track.artist)}</span>
          </div>
          <span class="track-label">${escapeHtml(track.label || "Label pending")}</span>
        </article>
      `,
    )
    .join("");
}

function renderStats(stats) {
  const yearData = stats.years[state.year];
  let tracks = yearData.tracks;

  if (state.show !== "all") {
    tracks = tracks.filter((track) => track.shows.includes(state.show));
  }

  const query = state.query.trim().toLowerCase();
  if (query) {
    tracks = tracks.filter((track) =>
      `${track.artist} ${track.title}`.toLowerCase().includes(query),
    );
  }

  $("#stats-summary").innerHTML = `
    <div class="summary-card">
      <span>Episodes indexed</span>
      <strong>${yearData.totalEpisodes}</strong>
    </div>
    <div class="summary-card">
      <span>Track appearances</span>
      <strong>${yearData.totalTrackplays}</strong>
    </div>
    <div class="summary-card">
      <span>Unique tracks</span>
      <strong>${yearData.tracks.length}</strong>
    </div>
  `;

  if (!tracks.length) {
    $("#stats-body").innerHTML = `
      <tr class="empty-row">
        <td colspan="6">
          ${state.year === "2027"
            ? "2027 collection begins with the first indexed episode."
            : "No tracks match the current filters."}
        </td>
      </tr>
    `;
    return;
  }

  $("#stats-body").innerHTML = tracks
    .map(
      (track, index) => `
        <tr>
          <td>${String(index + 1).padStart(2, "0")}</td>
          <td>
            <span class="table-track">${escapeHtml(track.title)}</span>
            <span class="table-artist">${escapeHtml(track.artist)}</span>
          </td>
          <td>${track.plays}</td>
          <td>${track.shows.map((show) => show === "asot" ? "ASOT" : "ABGT").join(", ")}</td>
          <td class="${track.beatportRank === null ? "metric-pending" : ""}">
            ${track.beatportRank ?? "Pending"}
          </td>
          <td class="${track.spotifyPopularity === null ? "metric-pending" : ""}">
            ${track.spotifyPopularity ?? "Pending"}
          </td>
        </tr>
      `,
    )
    .join("");
}

async function boot() {
  try {
    const [showsResponse, statsResponse] = await Promise.all([
      fetch("./data/shows.json"),
      fetch("./data/stats.json"),
    ]);

    if (!showsResponse.ok || !statsResponse.ok) {
      throw new Error("Unable to load calendar data.");
    }

    const [shows, stats] = await Promise.all([
      showsResponse.json(),
      statsResponse.json(),
    ]);

    renderHero(shows);
    renderShows(shows);
    renderTracklist(shows);
    renderStats(stats);

    document.querySelectorAll("[data-year]").forEach((button) => {
      button.addEventListener("click", () => {
        state.year = button.dataset.year;
        document.querySelectorAll("[data-year]").forEach((item) =>
          item.classList.toggle("active", item === button),
        );
        renderStats(stats);
      });
    });

    $("#show-filter").addEventListener("change", (event) => {
      state.show = event.target.value;
      renderStats(stats);
    });

    $("#track-search").addEventListener("input", (event) => {
      state.query = event.target.value;
      renderStats(stats);
    });
  } catch (error) {
    document.querySelector("main").innerHTML =
      `<section class="section"><h1>Calendar unavailable</h1><p>${escapeHtml(error.message)}</p></section>`;
  }
}

boot();
