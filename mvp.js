const SAVE_KEY = "planilla-baloncesto-v1";
const MARK_POINTS = { one: 1, two: 2, three: 3 };
const hasMark = (mark) => Object.prototype.hasOwnProperty.call(MARK_POINTS, mark);
const rowsHosts = {
  A: document.querySelector("#ranking-a-rows"),
  B: document.querySelector("#ranking-b-rows")
};
const leaderHosts = {
  A: document.querySelector("#team-a-leaders"),
  B: document.querySelector("#team-b-leaders")
};
const status = document.querySelector("#ranking-status");
const teamNames = { A: "Equipo A", B: "Equipo B" };
let lastSaved = null;

function getPlayerName(value, number) {
  return value.trim() || `Jugador #${number}`;
}

function getMarker(value) {
  if (value === true) return { points: 1 };
  if (!value || typeof value !== "object" || !hasMark(value.mark)) return null;
  return { points: MARK_POINTS[value.mark] };
}

function readTeam(state, team) {
  const players = new Map();
  for (let index = 0; index < 12; index++) {
    const numberValue = state[`team${team}.player.${index}.number`];
    if (numberValue === undefined || String(numberValue).trim() === "") continue;
    const number = String(Number(numberValue));
    if (!/^\d{1,2}$/.test(number)) continue;
    const nameValue = String(state[`team${team}.player.${index}.name`] || "").trim();
    const existing = players.get(number);
    if (existing) {
      if (existing.name === `Jugador #${number}` && nameValue) existing.name = nameValue;
    } else {
      players.set(number, { team, number, name: getPlayerName(nameValue, number), baskets: 0, points: 0 });
    }
  }

  let score = 0;
  let unassignedBaskets = 0;
  let unassignedPoints = 0;
  const hasPeriodProgress = [1, 2, 3, 4, 5].some((period) =>
    Array.from({ length: 135 }, (_, index) =>
      Object.prototype.hasOwnProperty.call(state, `progress.${period}.${team}.${index + 1}`)
    ).some(Boolean)
  );
  const periods = hasPeriodProgress ? [1, 2, 3, 4, 5] : [null];
  periods.forEach((period) => {
    for (let point = 1; point <= 135; point++) {
      const markerKey = period ? `progress.${period}.${team}.${point}` : `progress.${team}.${point}`;
      const scorerKey = period
        ? `progress.player.${period}.${team}.${point}`
        : `progress.player.${team}.${point}`;
      const marker = getMarker(state[markerKey]);
      if (!marker) continue;
      score += marker.points;
      const scorerValue = String(state[scorerKey] || "").trim();
      if (!/^\d{1,2}$/.test(scorerValue)) {
        unassignedBaskets++;
        unassignedPoints += marker.points;
        continue;
      }
      const number = String(Number(scorerValue));
      let player = players.get(number);
      if (!player) {
        player = { team, number, name: `Jugador #${number}`, baskets: 0, points: 0 };
        players.set(number, player);
      }
      player.baskets++;
      player.points += marker.points;
    }
  });
  return { players: Array.from(players.values()), score, unassignedBaskets, unassignedPoints };
}

function appendCell(row, text, className) {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) cell.className = className;
  row.append(cell);
}

function addEmptyRow(host, message) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = 5;
  cell.className = "empty-row";
  cell.textContent = message;
  row.append(cell);
  host.append(row);
}

function renderTeamRanking(team, data, hasSavedPlan) {
  const rowsHost = rowsHosts[team];
  const leaderHost = leaderHosts[team];
  const teamPlayers = data.players;
  const maxPoints = teamPlayers.reduce((highest, player) => Math.max(highest, player.points), 0);
  const leaders = teamPlayers
    .filter((player) => player.points > 0 && player.points === maxPoints)
    .sort((first, second) =>
      second.baskets - first.baskets ||
      Number(first.number) - Number(second.number) ||
      first.name.localeCompare(second.name, "es")
    );
  rowsHost.replaceChildren();
  leaderHost.replaceChildren();

  if (leaders.length) {
    leaders.forEach((player) => {
      const leader = document.createElement("div");
      leader.className = "leader-player";
      const number = document.createElement("span");
      number.className = "leader-number";
      number.textContent = `#${player.number}`;
      const details = document.createElement("div");
      details.className = "leader-details";
      const name = document.createElement("strong");
      name.textContent = player.name;
      const points = document.createElement("span");
      points.textContent = `${player.points} ${player.points === 1 ? "punto" : "puntos"}`;
      const badge = document.createElement("span");
      badge.className = "mvp-badge";
      badge.textContent = "MVP";
      details.append(name, points);
      leader.append(number, details, badge);
      leaderHost.append(leader);
    });
  } else {
    const emptyLeader = document.createElement("p");
    emptyLeader.className = "leader-empty";
    emptyLeader.textContent = hasSavedPlan ? "Sin anotaciones registradas." : "Guarda la planilla para ver al máximo anotador.";
    leaderHost.append(emptyLeader);
  }

  if (!hasSavedPlan) {
    addEmptyRow(rowsHost, "Aún no hay una planilla guardada.");
    return;
  }
  if (!teamPlayers.length) {
    addEmptyRow(rowsHost, "No hay jugadores registrados para este equipo.");
    return;
  }

  const ranking = teamPlayers.sort((first, second) =>
    second.baskets - first.baskets ||
    second.points - first.points ||
    Number(first.number) - Number(second.number) ||
    first.name.localeCompare(second.name, "es")
  );
  ranking.forEach((player, index) => {
    const row = document.createElement("tr");
    if (player.points > 0 && player.points === maxPoints) row.classList.add("mvp-top");
    const rank = player.baskets > 0 && index > 0 && ranking[index - 1].baskets === player.baskets
      ? rowsHost.lastElementChild.firstElementChild.textContent
      : String(index + 1);
    const rankCell = document.createElement("td");
    const rankBadge = document.createElement("span");
    rankBadge.className = "rank-badge";
    rankBadge.textContent = rank;
    rankCell.append(rankBadge);
    row.append(rankCell);

    const nameCell = document.createElement("td");
    nameCell.className = "player-name";
    nameCell.textContent = player.name;
    if (player.points > 0 && player.points === maxPoints) {
      const badge = document.createElement("span");
      badge.className = "mvp-badge";
      badge.textContent = "MVP";
      nameCell.append(badge);
    }
    row.append(nameCell);
    appendCell(row, player.number);
    appendCell(row, String(player.baskets), "baskets-value");
    appendCell(row, String(player.points), "points-value");
    rowsHost.append(row);
  });
}

function renderRanking() {
  let state = {};
  const raw = localStorage.getItem(SAVE_KEY);
  lastSaved = raw;
  if (raw) {
    try {
      state = JSON.parse(raw);
      if (!state || typeof state !== "object" || Array.isArray(state)) {
        throw new Error("Formato de planilla no válido");
      }
    } catch (error) {
      console.error("No se pudieron leer los datos guardados de la planilla.", error);
      status.textContent = "No se pudieron leer los datos de la planilla. Revisa el guardado e inténtalo de nuevo.";
      ["A", "B"].forEach((team) => {
        rowsHosts[team].replaceChildren();
        addEmptyRow(rowsHosts[team], "No se pudo cargar el ranking.");
        leaderHosts[team].textContent = "No se pudieron leer los datos.";
      });
      return;
    }
  }
  teamNames.A = String(state["match.teamA"] || "Equipo A").trim() || "Equipo A";
  teamNames.B = String(state["match.teamB"] || "Equipo B").trim() || "Equipo B";
  const teamA = readTeam(state, "A");
  const teamB = readTeam(state, "B");
  document.querySelector("#team-a-name").textContent = teamNames.A;
  document.querySelector("#team-b-name").textContent = teamNames.B;
  document.querySelector("#team-a-card-name").textContent = teamNames.A;
  document.querySelector("#team-b-card-name").textContent = teamNames.B;
  document.querySelector("#team-a-score").textContent = teamA.score;
  document.querySelector("#team-b-score").textContent = teamB.score;
  document.querySelector("#match-date").textContent = state["match.date"] || "";
  const hasSavedPlan = Boolean(raw);
  renderTeamRanking("A", teamA, hasSavedPlan);
  renderTeamRanking("B", teamB, hasSavedPlan);
  status.textContent = hasSavedPlan
    ? `${teamA.players.length} jugadores en ${teamNames.A} · ${teamB.players.length} en ${teamNames.B}.`
    : "Esperando datos de la planilla.";

  const unassignedBaskets = teamA.unassignedBaskets + teamB.unassignedBaskets;
  const unassignedPoints = teamA.unassignedPoints + teamB.unassignedPoints;
  document.querySelector("#unassigned-note").textContent = unassignedBaskets
    ? `${unassignedBaskets} ${unassignedBaskets === 1 ? "canasta" : "canastas"} (${unassignedPoints} ${unassignedPoints === 1 ? "punto" : "puntos"}) ${unassignedBaskets === 1 ? "está" : "están"} sin dorsal y no se asigna${unassignedBaskets === 1 ? "" : "n"} a un jugador.`
    : "Todas las canastas registradas están asociadas a un dorsal.";
}

document.querySelector("#refresh-ranking").addEventListener("click", renderRanking);
window.addEventListener("storage", (event) => {
  if (event.key === SAVE_KEY || event.key === null) renderRanking();
});
window.addEventListener("focus", renderRanking);
window.addEventListener("pageshow", renderRanking);
window.setInterval(() => {
  const current = localStorage.getItem(SAVE_KEY);
  if (current !== lastSaved) renderRanking();
}, 1000);

renderRanking();
