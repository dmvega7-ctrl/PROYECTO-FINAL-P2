// Genera los controles repetitivos de la planilla y mantiene el estado sincronizado.
const SAVE_KEY = "planilla-baloncesto-v1";
const PROGRESS_MARKS = {
  one: { symbol: "•", points: 1, label: "1 punto" },
  two: { symbol: "/", points: 2, label: "2 puntos" },
  three: { symbol: "○", points: 3, label: "3 puntos" }
};
const POINT_MARKS = { 1: "one", 2: "two", 3: "three" };
const hasProgressMark = (mark) => Object.prototype.hasOwnProperty.call(PROGRESS_MARKS, mark);
const getPeriodColor = (period) => Number(period) % 2 ? "red" : "blue";
const root = document.querySelector(".page");
const undoStack = [];
let isRestoring = false;
let editingPeriod = "";
let saveTimer;
let lastSnapshot;

function makeToggle(name, label, content, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.name = name;
  button.dataset.toggle = "true";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", "false");
  button.innerHTML = content;
  return button;
}

function buildTeam(team) {
  const timeoutHost = document.querySelector(`[data-timeouts="${team}"]`);
  const timeoutPeriods = [
    { group: "periodos-1-2", label: "Periodo 1", slots: 2 },
    { group: "periodos-3-4", label: "Periodo 3", slots: 3 },
    { group: "extra", label: "Periodo extra", slots: 3 }
  ];
  timeoutPeriods.forEach(({ group, label, slots }, groupIndex) => {
    for (let slot = 1; slot <= slots; slot++) {
      const btn = makeToggle(
        `team${team}.timeouts.${group}.${slot}`,
        `Tiempo muerto ${slot}, ${label}, Equipo ${team}`,
        '<span class="check-box"></span>',
        "timeout-cell"
      );
      btn.dataset.periodGroup = groupIndex;
      timeoutHost.append(btn);
    }
  });

  const collectiveHost = document.querySelector(`[data-collective="${team}"]`);
  const periodPairs = [
    [{ index: 0, label: "Periodo 1" }, { index: 2, label: "Periodo 3" }],
    [{ index: 1, label: "Periodo 2" }, { index: 3, label: "Periodo 4" }]
  ];
  const collectiveBlocks = [];
  const periodBadges = [];
  periodPairs.forEach((periods) => {
    const block = document.createElement("div");
    block.className = "collective-box";
    periods.forEach(({ index, label }) => {
      const row = document.createElement("div");
      row.className = "collective-row";
      for (let foul = 1; foul <= 4; foul++) {
        row.append(makeToggle(
          `team${team}.collective.${index}.${foul}`,
          `Equipo ${team}, ${label}, faul ${foul}`,
          foul,
          "foul-mark"
        ));
      }
      block.append(row);
    });
    const badges = document.createElement("div");
    badges.className = "collective-period-badges";
    periods.forEach(({ label }) => {
      const badge = document.createElement("span");
      badge.textContent = label.replace("Periodo ", "");
      badges.append(badge);
    });
    collectiveBlocks.push(block);
    periodBadges.push(badges);
  });
  collectiveHost.append(collectiveBlocks[0], periodBadges[1], collectiveBlocks[1]);

  const playersHost = document.querySelector(`[data-players="${team}"]`);
  for (let index = 0; index < 12; index++) {
    const row = document.createElement("tr");
    row.dataset.playerRow = "true";
    row.innerHTML = `<td><input name="team${team}.player.${index}.license" aria-label="Licencia jugador ${index + 1}, Equipo ${team}"></td>
      <td class="player-name"><input name="team${team}.player.${index}.name" aria-label="Nombre jugador ${index + 1}, Equipo ${team}"></td>
      <td class="player-number"><input name="team${team}.player.${index}.number" type="number" min="0" value="${index + 4}" aria-label="Dorsal jugador ${index + 1}, Equipo ${team}"></td>
      <td><input class="player-active" name="team${team}.player.${index}.active" type="checkbox" aria-label="Participación jugador ${index + 1}, Equipo ${team}"></td>`;
    for (let foul = 1; foul <= 5; foul++) {
      const cell = document.createElement("td");
      cell.className = "foul-cell";
      cell.append(makeToggle(`team${team}.player.${index}.foul.${foul}`, `Faul ${foul}, jugador ${index + 1}, Equipo ${team}`, "", "foul-toggle"));
      row.append(cell);
    }
    playersHost.append(row);
  }
}

function buildProgressive() {
  const host = document.querySelector("[data-progressive]");
  for (let block = 0; block < 3; block++) {
    const table = document.createElement("table");
    table.className = "progressive-block";
    const start = block * 45 + 1;
    const end = start + 44;
    table.innerHTML = `<thead><tr>
      <th class="player-column" aria-label="Dorsal anotador del Equipo A"></th>
      <th class="team-a-short" aria-label="Equipo A, puntos ${start} a ${end}">A</th>
      <th class="team-b-short" aria-label="Equipo B, puntos ${start} a ${end}">B</th>
      <th class="player-column" aria-label="Dorsal anotador del Equipo B"></th>
    </tr></thead><tbody></tbody>`;
    const body = table.querySelector("tbody");
    for (let score = start; score <= end; score++) {
      const row = document.createElement("tr");
      const makePlayerCell = (team) => {
        const cell = document.createElement("td");
        cell.className = "scorer-cell";
        const input = document.createElement("input");
        input.className = "scorer-number";
        input.type = "text";
        input.inputMode = "numeric";
        input.pattern = "[0-9]{1,2}";
        input.maxLength = 2;
        input.name = `progress.player.${team}.${score}`;
        input.setAttribute("aria-label", `Dorsal del anotador del Equipo ${team}, punto ${score}`);
        cell.append(input);
        return cell;
      };
      const aCell = document.createElement("td");
      const bCell = document.createElement("td");
      [["A", aCell], ["B", bCell]].forEach(([team, cell]) => {
        const button = makeToggle(
          `progress.${team}.${score}`,
          `Equipo ${team}, resultado progresivo ${score}, sin anotación`,
          `<span class="score-number">${score}</span><span class="mark-symbol" aria-hidden="true"></span>`,
          "point-button"
        );
        button.dataset.progressMark = "true";
        button.dataset.team = team;
        button.dataset.score = score;
        cell.classList.add("progress-cell");
        cell.append(button);
      });
      row.append(makePlayerCell("A"), aCell, bCell, makePlayerCell("B"));
      body.append(row);
    }
    host.append(table);
  }
}

buildTeam("A");
buildTeam("B");
buildProgressive();

function snapshot() {
  // Guarda valores y estados de casillas en un formato sencillo para deshacer y persistir.
  const values = {};
  root.querySelectorAll("[name]").forEach((element) => {
    if (element.matches("[data-progress-mark]")) {
      values[element.name] = element.dataset.mark
        ? { mark: element.dataset.mark, period: element.dataset.markPeriod }
        : false;
    } else if (element.matches("[data-toggle]")) values[element.name] = element.getAttribute("aria-pressed") === "true";
    else if (element.type === "checkbox") values[element.name] = element.checked;
    else values[element.name] = element.value;
  });
  ["final.a", "final.b", "final.winner"].forEach((name) => {
    values[`manual.${name}`] = root.querySelector(`[name="${name}"]`).dataset.edited === "true";
  });
  return values;
}

function updateUndoButton() {
  document.querySelector("#undo-action").disabled = undoStack.length === 0;
}

function pushUndo(previous) {
  undoStack.push(previous);
  if (undoStack.length > 50) undoStack.shift();
  updateUndoButton();
}

function getLockedScore(team) {
  let lockedScore = 0;
  for (let period = 1; period <= 5; period++) {
    if (editingPeriod && period >= Number(editingPeriod)) continue;
    if (root.querySelector(`[name="progress.closed.${period}"]`).value !== "true") continue;
    const savedScore = Number(root.querySelector(`[name="progress.closedScore.${period}.${team}"]`).value);
    if (Number.isFinite(savedScore) && savedScore > 0) {
      lockedScore = Math.max(lockedScore, savedScore);
      continue;
    }
    root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`).forEach((button) => {
      if (button.dataset.mark && Number(button.dataset.markPeriod) <= period) {
        lockedScore = Math.max(lockedScore, Number(button.dataset.score));
      }
    });
  }
  return lockedScore;
}

function getCumulativeScoreThrough(team, period) {
  return Array.from(root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`))
    .reduce((highest, button) => button.dataset.mark && Number(button.dataset.markPeriod) <= period
      ? Math.max(highest, Number(button.dataset.score))
      : highest, 0);
}

function getProgressiveScoreBefore(team, score) {
  return Array.from(root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`))
    .reduce((highest, button) => button.dataset.mark && Number(button.dataset.score) < score
      ? Math.max(highest, Number(button.dataset.score))
      : highest, 0);
}

function recordProgressMark(button) {
  const team = button.dataset.team;
  const period = root.querySelector('[name="progress.period"]').value;
  const targetScore = Number(button.dataset.score);
  if (!canEditPeriod(period)) {
    const status = document.querySelector("#save-status");
    status.textContent = "Para modificar un periodo cerrado, pulsa Editar.";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { status.textContent = "Cambios guardados"; }, 2500);
    return;
  }
  if (targetScore <= getLockedScore(team) || (button.dataset.mark && Number(button.dataset.markPeriod) < Number(period))) {
    const status = document.querySelector("#save-status");
    status.textContent = `El marcador hasta el último cuarto cerrado está bloqueado. Continúa después del ${getLockedScore(team)}.`;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { status.textContent = "Cambios guardados"; }, 2500);
    return;
  }
  const events = Array.from(root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`))
    .filter((current) => current.dataset.mark)
    .map((current) => ({
      score: Number(current.dataset.score),
      period: Number(current.dataset.markPeriod),
      mark: current.dataset.mark,
      scorer: root.querySelector(`[name="progress.player.${team}.${current.dataset.score}"]`).value
    }));
  const previous = snapshot();
  const clickedEvent = events.find((entry) => entry.score === targetScore);

  if (clickedEvent && clickedEvent.period === Number(period)) {
    const eventIndex = events.findIndex((entry) => entry.score === targetScore);
    if (eventIndex !== -1) events.splice(eventIndex, 1);
  } else {
    const previousScore = getProgressiveScoreBefore(team, targetScore);
    const points = targetScore - previousScore;
    const mark = POINT_MARKS[points];
    if (!mark) {
      const status = document.querySelector("#save-status");
      status.textContent = `Desde ${previousScore}, marca ${previousScore + 1} (1 punto), ${previousScore + 2} (2 puntos) o ${previousScore + 3} (3 puntos).`;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { status.textContent = "Cambios guardados"; }, 2500);
      return;
    }
    events.push({
      score: targetScore,
      period: Number(period),
      mark,
      scorer: clickedEvent ? "" : root.querySelector(`[name="progress.player.${team}.${targetScore}"]`).value
    });
  }

  pushUndo(previous);
  rebuildTeamProgress(team, events);
  recalculateClosedScores();
  updateDerivedState();
  lastSnapshot = snapshot();
  save(false);
}

function rebuildTeamProgress(team, events) {
  root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`).forEach((button) => {
    button.dataset.mark = "";
    button.dataset.markPeriod = "";
  });
  root.querySelectorAll(`[name^="progress.player.${team}."]`).forEach((input) => { input.value = ""; });
  events.forEach((entry) => {
    const button = root.querySelector(`[name="progress.${team}.${entry.score}"]`);
    button.dataset.mark = entry.mark;
    button.dataset.markPeriod = String(entry.period);
    root.querySelector(`[name="progress.player.${team}.${entry.score}"]`).value = entry.scorer;
  });
}

function recalculateClosedScores() {
  for (let period = 1; period <= 5; period++) {
    if (root.querySelector(`[name="progress.closed.${period}"]`).value !== "true") continue;
    ["A", "B"].forEach((team) => {
      root.querySelector(`[name="progress.closedScore.${period}.${team}"]`).value = getCumulativeScoreThrough(team, period);
    });
  }
}

function finishEditing() {
  if (!editingPeriod) return;
  editingPeriod = "";
  recalculateClosedScores();
  updateDerivedState();
  lastSnapshot = snapshot();
  save(false);
}

function updateNames() {
  const teamA = document.querySelector('[name="match.teamA"]').value.trim() || "Equipo A";
  const teamB = document.querySelector('[name="match.teamB"]').value.trim() || "Equipo B";
  document.querySelector('[name="teamA.name"]').value = teamA;
  document.querySelector('[name="teamB.name"]').value = teamB;
  document.querySelectorAll(".team-a-short").forEach((element) => {
    if (element.matches("input")) return;
    element.textContent = element.closest(".final-score-fields") ? teamA : "A";
  });
  document.querySelectorAll(".team-b-short").forEach((element) => {
    if (element.matches("input")) return;
    element.textContent = element.closest(".final-score-fields") ? teamB : "B";
  });
  document.querySelector('[name="teamA.name"]').value = teamA;
  document.querySelector('[name="teamB.name"]').value = teamB;
}

function updateTeamNameFromSheet(team) {
  const name = document.querySelector(`[name="team${team}.name"]`).value;
  document.querySelector(`[name="match.team${team}"]`).value = name;
  updateNames();
}

function getOpenPeriod() {
  for (let period = 1; period <= 5; period++) {
    if (root.querySelector(`[name="progress.closed.${period}"]`).value !== "true") return String(period);
  }
  return "";
}

function canEditPeriod(period) {
  return editingPeriod === String(period) || (!editingPeriod && String(period) === getOpenPeriod());
}

function updateProgressControls() {
  const periodInput = root.querySelector('[name="progress.period"]');
  if (!["1", "2", "3", "4", "5"].includes(periodInput.value)) periodInput.value = "1";
  const activePeriod = periodInput.value;
  const openPeriod = getOpenPeriod();
  root.querySelectorAll("[data-quarter]").forEach((button) => {
    const isActive = button.dataset.quarter === activePeriod;
    const isClosed = root.querySelector(`[name="progress.closed.${button.dataset.quarter}"]`).value === "true";
    button.setAttribute("aria-pressed", String(isActive));
    button.dataset.closed = String(isClosed);
    button.disabled = Boolean(editingPeriod);
    button.setAttribute("aria-label", `${button.textContent.trim()}${isClosed ? ", cerrado" : ""}${isActive ? ", seleccionado" : ""}`);
  });
  root.querySelectorAll("[data-progress-mark]").forEach((button) => {
    const mark = PROGRESS_MARKS[button.dataset.mark];
    const period = button.dataset.markPeriod;
    const isLocked = Number(button.dataset.score) <= getLockedScore(button.dataset.team);
    const isEditing = canEditPeriod(activePeriod);
    const gap = isEditing
      ? Number(button.dataset.score) - getProgressiveScoreBefore(button.dataset.team, Number(button.dataset.score))
      : 0;
    const canEditExisting = mark && Number(period) === Number(activePeriod);
    const canAddAtEmptyCell = !mark && POINT_MARKS[gap];
    const symbol = button.querySelector(".mark-symbol");
    const teamName = document.querySelector(`[name="match.team${button.dataset.team}"]`).value.trim() || `Equipo ${button.dataset.team}`;
    symbol.textContent = mark ? mark.symbol : "";
    button.dataset.periodColor = mark ? getPeriodColor(period) : "";
    button.disabled = Boolean(!isEditing || isLocked || !(canEditExisting || canAddAtEmptyCell));
    button.setAttribute("aria-pressed", String(Boolean(mark)));
    button.setAttribute(
      "aria-label",
      mark
        ? `${teamName}, periodo ${period}, marcador ${button.dataset.score}, ${mark.label}`
        : `${teamName}, marcador ${button.dataset.score}, sin anotación`
    );
  });
  root.querySelectorAll(".scorer-number").forEach((input) => {
    const [, , team, score] = input.name.split(".");
    const marker = root.querySelector(`[name="progress.${team}.${score}"]`);
    const belongsToAnotherPeriod = marker && marker.dataset.mark && Number(marker.dataset.markPeriod) !== Number(activePeriod);
    input.disabled = !canEditPeriod(activePeriod) || Number(score) <= getLockedScore(team) || Boolean(belongsToAnotherPeriod);
  });
  root.querySelectorAll("td.quarter-closed-red, td.quarter-closed-blue").forEach((cell) => {
    cell.classList.remove("quarter-closed-red", "quarter-closed-blue");
  });
  [1, 2, 3, 4, 5].forEach((period) => {
    if (root.querySelector(`[name="progress.closed.${period}"]`).value !== "true") return;
    ["A", "B"].forEach((team) => {
      const periodMarks = Array.from(root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`))
        .filter((button) => button.dataset.mark && button.dataset.markPeriod === String(period));
      const savedScore = root.querySelector(`[name="progress.closedScore.${period}.${team}"]`).value;
      const score = savedScore === ""
        ? Math.max(0, ...periodMarks.map((button) => Number(button.dataset.score)))
        : Number(savedScore);
      if (score <= 0) return;
      const lastButton = root.querySelector(`[data-progress-mark][data-team="${team}"][data-score="${score}"]`);
      const cell = lastButton && lastButton.closest("td");
      if (cell) cell.classList.add(period % 2 ? "quarter-closed-red" : "quarter-closed-blue");
    });
  });
  const closeButton = root.querySelector("[data-close-quarter]");
  const activeClosed = root.querySelector(`[name="progress.closed.${activePeriod}"]`).value === "true";
  closeButton.disabled = activeClosed || activePeriod !== openPeriod;
  closeButton.textContent = activeClosed
    ? "Periodo cerrado"
    : `Cerrar ${["", "1.er cuarto", "2.º cuarto", "3.er cuarto", "4.º cuarto", "tiempo extra"][Number(activePeriod)]}`;
  const editButton = root.querySelector("[data-edit-quarter]");
  const isManuallyEditing = editingPeriod === activePeriod;
  const canEditClosedPeriod = openPeriod ? Number(activePeriod) < Number(openPeriod) : true;
  editButton.disabled = isManuallyEditing ? editingPeriod !== activePeriod : !canEditClosedPeriod;
  editButton.setAttribute("aria-pressed", String(isManuallyEditing));
  editButton.textContent = isManuallyEditing
    ? "Guardar edición"
    : activePeriod === openPeriod ? "Periodo abierto" : "✎ Editar";
  editButton.setAttribute("aria-label", isManuallyEditing
    ? "Guardar edición del periodo seleccionado"
    : activePeriod === openPeriod ? "El periodo seleccionado permanece abierto" : "Editar el periodo seleccionado");
  if (editingPeriod) closeButton.disabled = true;
}

function scoreForPeriod(team, period) {
  const periodNumber = Number(period);
  const endScore = (quarter) => {
    if (quarter <= 0) return 0;
    const closed = root.querySelector(`[name="progress.closed.${quarter}"]`).value === "true";
    const savedClosure = root.querySelector(`[name="progress.closedScore.${quarter}.${team}"]`).value;
    return closed && savedClosure !== ""
      ? Number(savedClosure)
      : getCumulativeScoreThrough(team, quarter);
  };
  return Math.max(0, endScore(periodNumber) - endScore(periodNumber - 1));
}

function getProgressiveScore(team) {
  return Array.from(root.querySelectorAll(`[data-progress-mark][data-team="${team}"]`))
    .reduce((highest, button) => button.dataset.mark ? Math.max(highest, Number(button.dataset.score)) : highest, 0);
}

function updateDerivedState() {
  ["A", "B"].forEach((team) => {
    document.querySelectorAll(`[data-players="${team}"] tr`).forEach((row) => {
      const marked = row.querySelectorAll(".foul-toggle[aria-pressed='true']").length;
      row.classList.toggle("fouled-out", marked >= 5);
    });
  });
  const totalA = getProgressiveScore("A");
  const totalB = getProgressiveScore("B");
  document.querySelector("#progress-a").textContent = totalA;
  document.querySelector("#progress-b").textContent = totalB;

  const periodTotals = { A: 0, B: 0 };
  [1, 2, 3, 4, 5].forEach((period) => {
    ["A", "B"].forEach((team) => {
      const subtotal = scoreForPeriod(team, String(period));
      periodTotals[team] += subtotal;
      const periodName = period === 5 ? "extra" : `p${period}`;
      root.querySelector(`[name="periods.${periodName}.${team.toLowerCase()}"]`).value = subtotal;
    });
  });
  updateProgressControls();
  const finalA = document.querySelector('[name="final.a"]');
  const finalB = document.querySelector('[name="final.b"]');
  const finalTotalA = periodTotals.A;
  const finalTotalB = periodTotals.B;
  finalA.value = finalTotalA;
  finalB.value = finalTotalB;
  const winnerInput = document.querySelector('[name="final.winner"]');
  winnerInput.value = finalTotalA === finalTotalB
    ? ""
    : (finalTotalA > finalTotalB ? document.querySelector('[name="match.teamA"]').value : document.querySelector('[name="match.teamB"]').value);
}

function migrateProgressState(values) {
  const migrated = { ...values };
  const hasPeriodGrids = Object.keys(values).some((key) => /^progress\.[1-5]\.[AB]\.\d+$/.test(key));
  if (hasPeriodGrids) {
    ["A", "B"].forEach((team) => {
      let totalScore = 0;
      for (let period = 1; period <= 5; period++) {
        const periodEvents = [];
        for (let localScore = 1; localScore <= 135; localScore++) {
          const markerName = `progress.${period}.${team}.${localScore}`;
          const scorerName = `progress.player.${period}.${team}.${localScore}`;
          const savedMark = values[markerName];
          const mark = savedMark && typeof savedMark === "object"
            ? savedMark.mark
            : savedMark === true
              ? "one"
              : "";
          if (hasProgressMark(mark)) {
            periodEvents.push({ localScore, mark, scorer: values[scorerName] });
          }
          delete migrated[markerName];
          delete migrated[scorerName];
        }
        periodEvents.sort((first, second) => first.localScore - second.localScore).forEach((entry) => {
          totalScore += PROGRESS_MARKS[entry.mark].points;
          migrated[`progress.${team}.${totalScore}`] = { mark: entry.mark, period: String(period) };
          if (entry.scorer !== undefined) migrated[`progress.player.${team}.${totalScore}`] = entry.scorer;
        });
      }
    });
  }
  const activePeriod = ["1", "2", "3", "4", "5"].includes(String(migrated["progress.period"]))
    ? Number(migrated["progress.period"])
    : 1;
  for (let period = 1; period <= 5; period++) {
    const closedName = `progress.closed.${period}`;
    if (!(closedName in migrated)) migrated[closedName] = String(period < activePeriod);
    if (migrated[closedName] !== true && migrated[closedName] !== "true") continue;
    ["A", "B"].forEach((team) => {
      const closureName = `progress.closedScore.${period}.${team}`;
      if (migrated[closureName] !== undefined && migrated[closureName] !== "") return;
      let closureScore = 0;
      for (let score = 1; score <= 135; score++) {
        const savedMark = migrated[`progress.${team}.${score}`];
        if (!savedMark) continue;
        const savedPeriod = savedMark && typeof savedMark === "object" && ["1", "2", "3", "4", "5"].includes(String(savedMark.period))
          ? Number(savedMark.period)
          : 1;
        if (savedPeriod <= period) closureScore = Math.max(closureScore, score);
      }
      migrated[closureName] = String(closureScore);
    });
  }
  const firstOpenPeriod = [1, 2, 3, 4, 5].find((period) => migrated[`progress.closed.${period}`] !== true && migrated[`progress.closed.${period}`] !== "true");
  migrated["progress.period"] = String(firstOpenPeriod || 5);
  return migrated;
}

function restore(values) {
  values = migrateProgressState(values);
  isRestoring = true;
  root.querySelectorAll("[name]").forEach((element) => {
    if (!(element.name in values)) return;
    if (element.matches("[data-progress-mark]")) {
      const savedMark = values[element.name];
      const mark = savedMark && typeof savedMark === "object"
        ? savedMark.mark
        : savedMark === true
          ? "one"
          : "";
      element.dataset.mark = hasProgressMark(mark) ? mark : "";
      element.dataset.markPeriod = element.dataset.mark
        ? savedMark && typeof savedMark === "object" && ["1", "2", "3", "4", "5"].includes(String(savedMark.period))
          ? String(savedMark.period)
          : "1"
        : "";
    } else if (element.matches("[data-toggle]")) element.setAttribute("aria-pressed", values[element.name] ? "true" : "false");
    else if (element.type === "checkbox") element.checked = Boolean(values[element.name]);
    else element.value = values[element.name];
  });
  ["final.a", "final.b", "final.winner"].forEach((name) => {
    const element = root.querySelector(`[name="${name}"]`);
    element.dataset.edited = values[`manual.${name}`] ? "true" : "";
  });
  updateNames();
  updateDerivedState();
  isRestoring = false;
  lastSnapshot = snapshot();
}

function save(showMessage) {
  localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot()));
  const status = document.querySelector("#save-status");
  status.textContent = showMessage ? "Partido guardado" : "Guardado automáticamente";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { status.textContent = "Cambios guardados"; }, 1800);
}

function onChange(event) {
  const element = event.target;
  if (!element.matches("[name]")) return;
  if (!isRestoring) {
    const changedByBrowser = !element.matches("[data-toggle]");
    const current = snapshot();
    if (changedByBrowser && JSON.stringify(current) !== JSON.stringify(lastSnapshot)) {
      pushUndo(lastSnapshot || current);
    }
  }
  if (element.matches("[data-toggle]")) {
    if (!isRestoring) {
      pushUndo(lastSnapshot || snapshot());
    }
    const next = element.getAttribute("aria-pressed") !== "true";
    element.setAttribute("aria-pressed", String(next));
  }
  if (element.name === "match.teamA" || element.name === "match.teamB") updateNames();
  if (element.name === "teamA.name") updateTeamNameFromSheet("A");
  if (element.name === "teamB.name") updateTeamNameFromSheet("B");
  if (["final.a", "final.b", "final.winner"].includes(element.name)) element.dataset.edited = "true";
  updateDerivedState();
  lastSnapshot = snapshot();
  save(false);
}

root.addEventListener("input", onChange);
root.addEventListener("change", onChange);
root.addEventListener("click", (event) => {
  const editButton = event.target.closest("[data-edit-quarter]");
  if (editButton) {
    event.preventDefault();
    const period = root.querySelector('[name="progress.period"]').value;
    if (editingPeriod === period) {
      finishEditing();
      return;
    }
    const openPeriod = getOpenPeriod();
    if (openPeriod && Number(period) >= Number(openPeriod)) return;
    editingPeriod = period;
    updateProgressControls();
    return;
  }
  const quarterButton = event.target.closest("[data-quarter]");
  if (quarterButton) {
    event.preventDefault();
    const periodInput = root.querySelector('[name="progress.period"]');
    if (editingPeriod) finishEditing();
    const targetPeriod = quarterButton.dataset.quarter;
    periodInput.value = targetPeriod;
    periodInput.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const closeButton = event.target.closest("[data-close-quarter]");
  if (closeButton) {
    event.preventDefault();
    if (editingPeriod) return;
    const periodInput = root.querySelector('[name="progress.period"]');
    const period = periodInput.value;
    if (period !== getOpenPeriod()) return;
    ["A", "B"].forEach((team) => {
      root.querySelector(`[name="progress.closedScore.${period}.${team}"]`).value = getCumulativeScoreThrough(team, Number(period));
    });
    root.querySelector(`[name="progress.closed.${period}"]`).value = "true";
    const nextPeriod = getOpenPeriod();
    if (nextPeriod) periodInput.value = nextPeriod;
    periodInput.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const progressButton = event.target.closest("[data-progress-mark]");
  if (progressButton) {
    event.preventDefault();
    recordProgressMark(progressButton);
    return;
  }
  const button = event.target.closest("[data-toggle]");
  if (!button) return;
  event.preventDefault();
  button.dispatchEvent(new Event("change", { bubbles: true }));
});

document.querySelector("#save-game").addEventListener("click", () => save(true));
document.querySelector("#print-game").addEventListener("click", () => window.print());
document.querySelector("#undo-action").addEventListener("click", () => {
  const previous = undoStack.pop();
  if (!previous) return;
  restore(previous);
  updateUndoButton();
  save(false);
});
document.querySelector("#export-json").addEventListener("click", () => {
  const data = { format: "planilla-baloncesto-v1", exportedAt: new Date().toISOString(), match: snapshot() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "planilla-baloncesto.json";
  document.body.append(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1000);
});
document.querySelector("#new-game").addEventListener("click", () => {
  if (!window.confirm("¿Crear un partido nuevo? Se limpiarán los datos guardados de esta planilla.")) return;
  localStorage.removeItem(SAVE_KEY);
  window.location.reload();
});

const saved = localStorage.getItem(SAVE_KEY);
if (saved) {
  try {
    restore(JSON.parse(saved));
  } catch (error) {
    console.error("No se pudieron cargar los datos guardados de la planilla.", error);
    document.querySelector("#save-status").textContent = "No se pudo cargar el guardado";
  }
} else {
  updateNames();
  updateDerivedState();
  lastSnapshot = snapshot();
}
