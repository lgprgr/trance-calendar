(function (root) {
  function normalize(value) {
    return String(value)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function isIdTrack(track) {
    return /\bid\b/i.test(`${track.artist ?? ""} ${track.title ?? ""}`);
  }

  function baseTitle(title) {
    let result = String(title).trim();
    let previous;

    do {
      previous = result;
      result = result
        .replace(
          /\s*(?:\([^)]*(?:remix|rework|edit|mix|vip|bootleg|dub)[^)]*\)|\[[^\]]*(?:remix|rework|edit|mix|vip|bootleg|dub)[^\]]*\])\s*$/i,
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
          variants: [],
        };
        byKey.set(key, entry);
        merged.push(entry);
      }

      entry.plays += track.plays;
      entry.variants.push({ title: track.title, plays: track.plays });
      track.shows.forEach((show) => {
        if (!entry.shows.includes(show)) entry.shows.push(show);
      });
    });

    return merged.sort(
      (a, b) => b.plays - a.plays || a.title.localeCompare(b.title),
    );
  }

  function applyFilters(tracks, options) {
    let filtered = tracks.slice();

    if (options.hideIds) {
      filtered = filtered.filter((track) => !isIdTrack(track));
    }

    if (options.mergeRemixes) {
      filtered = mergeRemixes(filtered);
    }

    if (options.hideSingles) {
      filtered = filtered.filter((track) => track.plays > 1);
    }

    return filtered;
  }

  root.TranceStats = {
    applyFilters,
    baseTitle,
    isIdTrack,
    mergeRemixes,
  };
})(globalThis);
