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
    zone: "Europe/Amsterdam",
    hour: 20,
    logo:
      "https://www.astateoftrance.com/wp-content/uploads/2025/02/NEW-LOGO-AVB-OCT-2015-PNGwhite.png",
  },
  abgt: {
    name: "Group Therapy",
    host: "Above & Beyond",
    zone: "Europe/London",
    hour: 19,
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

const visitorZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Detroit";

function broadcastStart(id, date) {
  // Resolve the local evening hour in the broadcaster's zone on this date.
  const { zone, hour } = SHOWS[id];
  const reference = Date.parse(date + "T19:00:00Z");
  const localHour = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hour: "2-digit", hourCycle: "h23",
  }).format(reference);
  return reference + (hour - Number(localHour)) * 3600000;
}

function upcomingEpisode(show, now = Date.now()) {
  if (!show.nextEpisode) return null;
  const week = 7 * 86400000;
  const first = Date.parse(show.nextEpisode.date);
  let day = first + Math.max(0, Math.floor((now - first) / week)) * week;
  const announced = Date.parse(show.announcement?.startsAt);
  function slot(date) {
    const start = broadcastStart(show.id, new Date(date).toISOString().slice(0, 10));
    return Math.abs(announced - start) < 86400000 ? announced : start;
  }
  let start = slot(day);
  if (start <= now) {
    day += week;
    start = slot(day);
  }
  const instant = new Date(start);
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: visitorZone }).format(instant);
  return { date, instant, announcement: start === announced ? show.announcement : null };
}

function renderBroadcastTime(instant) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: visitorZone, weekday: "short", month: "short", day: "numeric",
  }).formatToParts(instant);
  const { weekday, month, day } = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: visitorZone, hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(instant);
  return `<time class="calendar-event-date" datetime="${instant.toISOString()}">
    <span>${weekday}</span><strong>${day}</strong><span>${month}</span>
    <span class="broadcast-time">${time}</span>
  </time>`;
}

function youtubeLink(broadcast, fallback) {
  const name = escapeHtml(broadcast?.title || fallback);
  const icon = `<svg width="19" height="14" viewBox="0 0 20 14" aria-hidden="true">
    <rect width="20" height="14" rx="4" fill="currentColor"/>
    <path d="M8 4v6l5-3z" fill="white"/>
  </svg>`;
  if (!/^[\w-]{11}$/.test(broadcast?.videoId ?? "")) {
    const label = `YouTube link unavailable for ${name}`;
    return `<span class="youtube-link" role="img" aria-label="${label}" title="${label}">${icon}</span>`;
  }
  const label = `Watch ${name} on YouTube (opens in a new tab)`;
  return `<a class="youtube-link" href="https://www.youtube.com/watch?v=${broadcast.videoId}"
    target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}">${icon}</a>`;
}

function renderAnnouncement(announcement) {
  if (!announcement) return "";
  const { title } = announcement;
  const subtitle = title.replace(/^(?:A State of Trance|Group Therapy)\s+/i, "")
    .replace(/^(\d+)\s+with Above & Beyond and /i, "Episode $1 · ")
    .replace(/^Episode (\d+)\s+-\s+/i, "Episode $1 · ");
  return `<span class="announcement" title="${escapeHtml(title)}">${escapeHtml(subtitle)}</span>`;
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
    .map((show) => ({ ...show, nextEpisode: upcomingEpisode(show) }))
    .filter((show) => show.nextEpisode?.date.startsWith(state.year));

  if (!upcoming.length) {
    $("#show-grid").innerHTML =
      '<div class="empty-calendar">No upcoming shows for this year.</div>';
  } else {
    $("#show-grid").innerHTML = upcoming
      .map((show) => {
        const next = show.nextEpisode;
        const artist = SHOWS[show.id];
        return `
          <article class="calendar-event ${show.id}">
            <div class="calendar-event-top">
              <img class="artist-logo" src="${artist.logo}" alt="${escapeHtml(artist.host)}" />
              ${renderBroadcastTime(next.instant)}
            </div>
            <div class="calendar-event-footer">
              <div>
                <h3>${escapeHtml(show.name)}</h3>
                ${renderAnnouncement(next.announcement)}
              </div>
              ${youtubeLink(next.announcement, show.name)}
            </div>
          </article>
        `;
      })
      .join("");
  }

  const updated = new Date(shows.updatedAt);
  $("#data-status").dateTime = shows.updatedAt;
  $("#data-status").textContent =
    updated.toLocaleDateString("en", { dateStyle: "medium" });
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

function episodeWeeks(shows, episodes) {
  const rows = [...episodes];
  for (const show of shows.shows) {
    const next = show.nextEpisode;
    if (next && broadcastStart(show.id, next.date) + 2 * 3600000 <= Date.now() &&
        !episodes.some((entry) => entry.show === show.id && entry.number === next.number)) {
      rows.push({ ...next, show: show.id, pending: true });
    }
  }

  const weeks = new Map();
  for (const entry of rows.sort((a, b) => b.date.localeCompare(a.date))) {
    if (!entry.date.startsWith(state.year)) continue;
    const day = new Date(entry.date);
    const monday = day.getTime() - ((day.getUTCDay() + 6) % 7) * 86400000;
    if (!weeks.has(monday)) weeks.set(monday, { asot: [], abgt: [] });
    weeks.get(monday)[entry.show].push(entry);
  }
  return [...weeks.values()];
}

function episodeSubtitle(entry) {
  const title = entry.broadcast?.title;
  if (!title) return "";
  if (!entry.number) return title.replace(/^Group Therapy\s+/i, "");
  return title
    .replace(/^(?:A State of Trance (?:Episode )?|ASOT\s*#?)\d+\s*[:–—-]?\s*/i, "")
    .replace(/\s*\(?@astateoftrance\)?$/i, "")
    .replace(/^(?:Above & Beyond: )?Group Therapy \d+\s*/i, "")
    .replace(/^with Above & Beyond and /i, "With ")
    .replace(/^with Above & Beyond - /i, "")
    .replace(/^live at /i, "Live at ")
    .replace(/\s*\(Official\) #ABGT\d+$/i, "");
}

function episodeButton(entry, showId, id) {
  if (!entry) return '<div class="episode-gap" aria-hidden="true">—</div>';
  const subtitle = episodeSubtitle(entry);
  const name = entry.number ? `Episode ${entry.number}` : subtitle ? "Special" : entry.title;
  const status = entry.pending ? "Tracklist pending" : `${entry.tracklist.length} tracks`;
  const content = `
    <strong>${escapeHtml(name)}</strong>
    ${subtitle ? `<small title="${escapeHtml(entry.broadcast.title)}">${escapeHtml(subtitle)}</small>` : ""}
    <time datetime="${entry.date}">${formatDate(entry.date)}</time>
    <span>${status}</span>`;
  const fallback = SHOWS[showId].name + " " + name;
  const summary = entry.pending
    ? `<div class="episode-summary pending">${content}</div>`
    : `<button type="button" class="episode-summary" aria-expanded="false"
        aria-label="${escapeHtml(entry.broadcast?.title ?? fallback)}, ${formatDate(entry.date)}, ${status}"
        aria-controls="${id}">${content}</button>`;
  return `<div class="episode-cell">${summary}${youtubeLink(entry.broadcast, fallback)}</div>`;
}

function renderTracklists(shows, episodes) {
  const weeks = episodeWeeks(shows, episodes);
  const showIds = ["asot", "abgt"];
  const headings = showIds.map((id) => {
    const show = SHOWS[id];
    const count = weeks.reduce((total, week) => total + week[id].length, 0);
    return `<div class="show-column-heading ${id}-column">
      <img class="artist-logo" src="${show.logo}" alt="${escapeHtml(show.host)}" />
      <h3>${escapeHtml(show.name)}</h3>
      <span class="show-count">${count} ${count === 1 ? "episode" : "episodes"}</span>
    </div>`;
  }).join("");

  const entries = new Map();
  const rows = weeks.flatMap((week, weekIndex) => {
    // A special and the regular show can both land in the same week.
    return Array.from({ length: Math.max(week.asot.length, week.abgt.length) }, (_, index) => {
      const panels = [];
      const buttons = showIds.map((showId) => {
        const entry = week[showId][index];
        const id = `tracks-${showId}-${weekIndex}-${index}`;
        if (entry && !entry.pending) {
          entries.set(id, entry);
          panels.push(`<div id="${id}" class="episode-tracklist ${showId}" hidden></div>`);
        }
        return episodeButton(entry, showId, id);
      });
      return `<div class="episode-week">${buttons.join("")}${panels.join("")}</div>`;
    });
  });
  const grid = $("#tracklist-content");
  grid.innerHTML = `<div class="show-headings">${headings}</div>` +
    (rows.join("") || '<p class="empty-show">No stored episodes for this year.</p>');
  grid.onclick = (event) => {
    const button = event.target.closest("button[aria-controls]");
    if (!button) return;
    const id = button.getAttribute("aria-controls");
    const panel = document.getElementById(id);
    if (panel.hidden && window.matchMedia("(max-width: 800px)").matches) {
      const other = button.closest(".episode-week").querySelector('[aria-expanded="true"]');
      if (other) {
        other.setAttribute("aria-expanded", "false");
        document.getElementById(other.getAttribute("aria-controls")).hidden = true;
      }
    }
    if (!panel.hasChildNodes()) panel.innerHTML = renderTracklist(entries.get(id));
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  };
}

function renderStats(stats) {
  const yearData = stats.years[state.year] ?? { tracks: [], totalEpisodes: 0 };
  let tracks = TranceStats.applyFilters(yearData.tracks, {
    selectedShows: state.shows,
    hideIds: state.hideIds,
    mergeRemixes: state.mergeRemixes,
    hideSingles: state.hideSingles,
  });

  const query = TranceStats.normalize(state.query);
  if (query) {
    tracks = tracks.filter((track) => {
      const variantTitles = track.variants?.map((variant) => variant.title) ?? [];
      return TranceStats.normalize([track.artist, track.title, ...variantTitles].join(" "))
        .includes(query);
    });
  }

  if (!tracks.length) {
    $("#stats-body").innerHTML = `
      <tr class="empty-row">
        <td colspan="3">
          ${!yearData.totalEpisodes
            ? "No episodes stored for " + state.year + "."
            : !state.shows.asot && !state.shows.abgt
              ? "Select a show to see tracks."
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
  renderTracklists(shows, episodes);
  renderStats(stats);
  document.querySelectorAll("[data-year]").forEach((button) => {
    const selected = button.dataset.year === state.year;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

async function boot() {
  try {
    const shows = await fetchJson("./data/shows.json");
    const version = encodeURIComponent(shows.updatedAt);
    const [episodes, stats] = await Promise.all([
      fetchJson("./data/episodes.json?v=" + version),
      fetchJson("./data/stats.json?v=" + version),
    ]);

    if (shows.updatedAt !== stats.updatedAt ||
        Object.values(stats.years).reduce((total, year) => total + year.totalEpisodes, 0) !== episodes.length) {
      throw new Error("A data update is in progress. Reload the calendar in a moment.");
    }
    const years = new Set(Object.keys(stats.years));
    for (const show of shows.shows) {
      const next = upcomingEpisode(show);
      if (next) years.add(next.date.slice(0, 4));
    }
    const currentYear = String(new Date().getFullYear());
    if (years.has(currentYear)) state.year = currentYear;
    $(".year-switch").replaceChildren(...[...years].sort().map((year) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.year = year;
      button.textContent = year;
      return button;
    }));
    renderYear(shows, episodes, stats);
    setInterval(() => renderShows(shows), 60000);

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
