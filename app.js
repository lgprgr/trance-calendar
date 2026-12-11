const state = {
  year: "2027",
  show: "all",
  query: "",
};

function $(selector) {
  return document.querySelector(selector);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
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

function renderShows(shows) {
  $("#show-grid").innerHTML = shows.shows
    .map((show) => {
      const next = show.nextEpisode;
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
        </article>
      `;
    })
    .join("");

  $("#data-status").textContent =
    `Data refreshed ${formatDate(shows.updatedAt.slice(0, 10))}`;
}

function renderTracklist(episode) {
  return episode.tracklist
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

function renderTracklists(episodes) {
  const showDefinitions = [
    { id: "asot", name: "A State of Trance" },
    { id: "abgt", name: "Group Therapy" },
  ];

  $("#tracklist-content").innerHTML = showDefinitions
    .map((show) => {
      const showEpisodes = episodes
        .filter((episode) => episode.show === show.id)
        .sort((a, b) => b.date.localeCompare(a.date));

      return `
        <section class="show-tracklists">
          <h3>${escapeHtml(show.name)}</h3>
          ${showEpisodes
            .map(
              (episode, index) => `
                <details class="episode-details" ${index === 0 ? "open" : ""}>
                  <summary>
                    <span class="episode-summary-number">Episode ${episode.number}</span>
                    <span>${escapeHtml(formatDate(episode.date))}</span>
                    <span>${episode.tracklist.length} tracks</span>
                  </summary>
                  <div class="episode-tracklist">
                    ${renderTracklist(episode)}
                  </div>
                </details>
              `,
            )
            .join("")}
        </section>
      `;
    })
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

  if (!tracks.length) {
    $("#stats-body").innerHTML = `
      <tr class="empty-row">
        <td colspan="4">
          ${state.year === "2027"
            ? "2027 starts with the first stored episode."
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
        </tr>
      `,
    )
    .join("");
}

async function boot() {
  try {
    const [showsResponse, episodesResponse, statsResponse] = await Promise.all([
      fetch("./data/shows.json"),
      fetch("./data/episodes.json"),
      fetch("./data/stats.json"),
    ]);

    if (!showsResponse.ok || !episodesResponse.ok || !statsResponse.ok) {
      throw new Error("Unable to load calendar data.");
    }

    const [shows, episodes, stats] = await Promise.all([
      showsResponse.json(),
      episodesResponse.json(),
      statsResponse.json(),
    ]);

    renderShows(shows);
    renderTracklists(episodes);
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
