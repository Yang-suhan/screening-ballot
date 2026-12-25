export function drawFilms(films, random = Math.random) {
  function shuffled(items) {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  }
  const ordered = [...films].sort((left, right) => left.rank - right.rank);
  const favorites = ordered.slice(0, 3);
  const discoveries = shuffled(ordered.slice(3)).slice(0, 3);
  return shuffled([...favorites, ...discoveries]);
}

export function tally(films, ballots) {
  const counts = new Map(films.map(({ id }) => [id, 0]));
  for (const ballot of ballots) {
    for (const id of new Set(ballot)) {
      if (counts.has(id)) counts.set(id, counts.get(id) + 1);
    }
  }
  return films.map(film => ({ ...film, votes: counts.get(film.id) }))
    .sort((left, right) => right.votes - left.votes);
}
