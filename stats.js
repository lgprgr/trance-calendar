(function (root) {
  function normalize(value) {
    return String(value)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function isIdTrack(track) {
    return /\bid\b/i.test(`${track.artist ?? ""} ${track.title ?? ""}`);
  }

  function spotifyLinkHref(url) {
    const match = String(url ?? "").match(
      /open\.spotify\.com\/track\/([A-Za-z0-9]+)/,
    );
    return match ? `spotify:track:${match[1]}` : String(url ?? "");
  }

  function baseTitle(title) {
    let result = String(title).trim();
    let previous;

    do {
      previous = result;
      result = result
        .replace(
          /\s*(?:\([^)]*(?:remix|rework|edit|mix|vip|bootleg|dub)\b[^)]*\)|\[[^\]]*(?:remix|rework|edit|mix|vip|bootleg|dub)\b[^\]]*\])\s*$/i,
          "",
        )
        .trim();
    } while (result !== previous);

    return result || String(title).trim();
  }

  function mergeRemixes(tracks) {
    const merged = [];
    const byKey = new Map();

    tracks.forEach((track) => {
      const title = baseTitle(track.title);
      const key = `${normalize(track.artist)}|${normalize(title)}`;
      let entry = byKey.get(key);

      if (!entry) {
        entry = {
          artist: track.artist,
          title,
          plays: 0,
          shows: [],
          perShow: {},
          variants: [],
          spotifyUrl: null,
        };
        byKey.set(key, entry);
        merged.push(entry);
      }

      entry.plays += track.plays;
      if (
        track.spotifyUrl &&
        (!entry.spotifyUrl ||
          entry.spotifyUrl.includes("/search/") &&
            track.spotifyUrl.includes("/track/"))
      ) {
        entry.spotifyUrl = track.spotifyUrl;
      }
      const trackPerShow = track.perShow ?? {};
      Object.entries(trackPerShow).forEach(([show, plays]) => {
        entry.perShow[show] = (entry.perShow[show] ?? 0) + plays;
      });
      entry.variants.push({
        title: track.title,
        plays: track.plays,
        spotifyUrl: track.spotifyUrl ?? null,
      });
      track.shows.forEach((show) => {
        if (!entry.shows.includes(show)) entry.shows.push(show);
      });
    });

    return merged.sort(
      (a, b) => b.plays - a.plays || a.title.localeCompare(b.title),
    );
  }

  function projectShows(tracks, selectedShows) {
    const enabledShows = Object.entries(selectedShows ?? {})
      .filter(([, enabled]) => enabled)
      .map(([show]) => show);

    if (!enabledShows.length) return [];

    return tracks.flatMap((track) => {
      const sourcePerShow = track.perShow ?? {};
      if (
        !track.perShow &&
        track.shows?.length === 1
      ) {
        sourcePerShow[track.shows[0]] = track.plays;
      }
      const projectedPerShow = {};
      let plays = 0;

      enabledShows.forEach((show) => {
        const count = sourcePerShow[show] ?? 0;
        if (count > 0) {
          projectedPerShow[show] = count;
          plays += count;
        }
      });

      if (!plays) return [];

      return [{
        ...track,
        plays,
        shows: enabledShows.filter((show) => projectedPerShow[show]),
        perShow: projectedPerShow,
      }];
    });
  }

  function applyFilters(tracks, options) {
    let filtered = projectShows(
      tracks,
      options.selectedShows ?? { asot: true, abgt: true },
    );

    if (options.hideIds) {
      filtered = filtered.filter((track) => !isIdTrack(track));
    }

    if (options.mergeRemixes) {
      filtered = mergeRemixes(filtered);
    }

    if (options.hideSingles) {
      filtered = filtered.filter((track) => track.plays > 1);
    }

    return filtered.sort(
      (a, b) => b.plays - a.plays || a.title.localeCompare(b.title),
    );
  }

  root.TranceStats = {
    normalize,
    applyFilters,
    baseTitle,
    isIdTrack,
    mergeRemixes,
    projectShows,
    spotifyLinkHref,
  };
})(globalThis);
