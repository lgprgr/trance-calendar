const state = {
  year: "2026",
  query: "",
  shows: {
    asot: true,
    abgt: true,
  },
  hideIds: true,
  mergeRemixes: true,
  hideSingles: true,
  spotifyLinks: false,
};

const SHOWS = {
  asot: {
    name: "A State of Trance",
    host: "Armin van Buuren",
    logo:
      "https://www.astateoftrance.com/wp-content/themes/asot/media/images/logo-word.svg",
  },
  abgt: {
    name: "Group Therapy",
    host: "Above & Beyond",
    logo: "https://www.biggerthanallofus.com/logo.svg",
  },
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

function dateParts(value) {
  const date = new Date(`${value}T12:00:00Z`);
  return {
    month: new Intl.DateTimeFormat("en", {
      month: "short",
      timeZone: "UTC",
    })
      .format(date)
      .toUpperCase(),
    day: new Intl.DateTimeFormat("en", {
      day: "numeric",
      timeZone: "UTC",
    }).format(date),
  };
}

function relativeDate(value) {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (Date.parse(value) - today) / 86400000;
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1) return `In ${diff} days`;
  return "Tracklist pending";
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Data request failed (${response.status})`);
  }
  return response.json();
}

function renderShows(shows) {
  const upcoming = shows.shows
    .map((show) => ({
      ...show,
      nextEpisode:
        show.nextEpisode?.date.slice(0, 4) === state.year
          ? show.nextEpisode
          : null,
    }))
    .filter((show) => show.nextEpisode);

  if (!upcoming.length) {
    $("#show-grid").innerHTML =
      '<div class="empty-calendar">No upcoming shows for this year.</div>';
  } else {
    $("#show-grid").innerHTML = upcoming
      .map((show) => {
        const next = show.nextEpisode;
        const parts = dateParts(next.date);
        return `
          <article class="calendar-event ${show.id}">
            <div class="calendar-event-top">
              <img class="show-logo" src="${SHOWS[show.id].logo}" alt="${escapeHtml(SHOWS[show.id].name)}" />
              <div class="calendar-event-date">
                <strong>${parts.day}</strong>
                <span>${parts.month}</span>
              </div>
            </div>
            <h3>${escapeHtml(next.title)}</h3>
            <p>${escapeHtml(SHOWS[show.id].host)} · ${relativeDate(next.date)}</p>
            <div class="calendar-event-footer">
              <span>Episode ${next.number}</span>
              <span>${escapeHtml(formatDate(next.date))}</span>
            </div>
          </article>
        `;
      })
      .join("");
  }

  const updated = new Date(shows.updatedAt);
  $("#data-status").textContent =
    `Data updated ${updated.toLocaleDateString("en", { dateStyle: "medium" })}`;
  $("#data-status").title = updated.toLocaleString();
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
  const yearEpisodes = episodes.filter(
    (episode) => episode.date.slice(0, 4) === state.year,
  );

  $("#tracklist-content").innerHTML = ["asot", "abgt"]
    .map((showId) => {
      const showEpisodes = yearEpisodes
        .filter((episode) => episode.show === showId)
        .sort(
          (a, b) =>
            b.number - a.number || b.date.localeCompare(a.date),
        );
      const show = SHOWS[showId];

      return `
        <section class="show-column ${showId}-column">
          <div class="show-column-heading">
            <div class="show-heading">
              <img src="${show.logo}" alt="${escapeHtml(show.name)}" />
              <h3>${escapeHtml(show.name)}</h3>
            </div>
            <span class="show-count">${showEpisodes.length} episodes</span>
          </div>
          ${
            showEpisodes.length
              ? `<div class="episode-list">${showEpisodes
                  .map(
                    (episode) => `
                      <details class="episode-details">
                        <summary>
                          <span class="episode-summary-number">Episode ${episode.number}${episode.provisional ? " · Provisional" : ""}</span>
                          <span>${escapeHtml(formatDate(episode.date))}</span>
                          <span>${episode.tracklist.length} tracks</span>
                        </summary>
                        ${episode.provisional
                          ? `<p class="panel-note">Tracklist from <a href="https://miroppb.com/ASOT/${episode.number}" target="_blank" rel="noopener">MiroPPB ↗</a> while the official list is pending.</p>`
                          : ""}
                        <div class="episode-tracklist">
                          ${renderTracklist(episode)}
                        </div>
                      </details>
                    `,
                  )
                  .join("")}</div>`
              : '<p class="empty-show">No stored episodes for this year.</p>'
          }
        </section>
      `;
    })
    .join("");
}

function renderStats(stats) {
  const yearData = stats.years[state.year];
  let tracks = TranceStats.applyFilters(yearData.tracks, {
    selectedShows: state.shows,
    hideIds: state.hideIds,
    mergeRemixes: state.mergeRemixes,
    hideSingles: state.hideSingles,
  });

  const query = state.query.trim().toLowerCase();
  if (query) {
    tracks = tracks.filter((track) => {
      const variantTitles = track.variants?.map((variant) => variant.title) ?? [];
      return `${track.artist} ${track.title} ${variantTitles.join(" ")}`
        .toLowerCase()
        .includes(query);
    });
  }

  if (!tracks.length) {
    $("#stats-body").innerHTML = `
      <tr class="empty-row">
        <td colspan="3">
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
            ${
              state.spotifyLinks && track.spotifyUrl
                ? `<a class="table-track spotify-link" href="${escapeHtml(TranceStats.spotifyLinkHref(track.spotifyUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(track.title)}</a>`
                : `<span class="table-track">${escapeHtml(track.title)}</span>`
            }
            <span class="table-artist">${escapeHtml(track.artist)}</span>
            ${
              state.mergeRemixes && track.variants?.length > 1
                ? `<span class="merged-remixes">${track.variants
                    .map(
                      (variant) =>
                        state.spotifyLinks && variant.spotifyUrl
                          ? `<span><a class="spotify-link" href="${escapeHtml(TranceStats.spotifyLinkHref(variant.spotifyUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(variant.title)}</a> <b>${variant.plays}</b></span>`
                          : `<span>${escapeHtml(variant.title)} <b>${variant.plays}</b></span>`,
                    )
                    .join("")}</span>`
                : ""
            }
          </td>
          <td>
            <span class="table-plays">${track.plays}</span>
            ${
              state.shows.asot &&
              state.shows.abgt &&
              track.perShow
                ? `<span class="play-breakdown">ASOT ${track.perShow.asot ?? 0} · ABGT ${track.perShow.abgt ?? 0}</span>`
                : ""
            }
          </td>
        </tr>
      `,
    )
    .join("");
}

function renderYear(shows, episodes, stats) {
  renderShows(shows);
  renderTracklists(episodes);
  renderStats(stats);
  document.querySelectorAll("[data-year]").forEach((button) =>
    button.classList.toggle("active", button.dataset.year === state.year),
  );
}

async function boot() {
  try {
    const [shows, episodes, stats] = await Promise.all([
      fetchJson("./data/shows.json"),
      fetchJson("./data/episodes.json"),
      fetchJson("./data/stats.json"),
    ]);

    renderYear(shows, episodes, stats);

    document.querySelectorAll("[data-year]").forEach((button) => {
      button.addEventListener("click", () => {
        state.year = button.dataset.year;
        renderYear(shows, episodes, stats);
      });
    });

    $("#show-asot").addEventListener("change", (event) => {
      state.shows.asot = event.target.checked;
      renderStats(stats);
    });

    $("#show-abgt").addEventListener("change", (event) => {
      state.shows.abgt = event.target.checked;
      renderStats(stats);
    });

    $("#track-search").addEventListener("input", (event) => {
      state.query = event.target.value;
      renderStats(stats);
    });

    $("#hide-ids").addEventListener("change", (event) => {
      state.hideIds = event.target.checked;
      renderStats(stats);
    });

    $("#merge-remixes").addEventListener("change", (event) => {
      state.mergeRemixes = event.target.checked;
      renderStats(stats);
    });

    $("#hide-singles").addEventListener("change", (event) => {
      state.hideSingles = event.target.checked;
      renderStats(stats);
    });

    $("#spotify-links").addEventListener("change", (event) => {
      state.spotifyLinks = event.target.checked;
      renderStats(stats);
    });
  } catch (error) {
    document.querySelector("main").innerHTML =
      `<section class="calendar-panel"><h1>Calendar unavailable</h1><p>${escapeHtml(error.message)}</p></section>`;
  }
}

boot();
