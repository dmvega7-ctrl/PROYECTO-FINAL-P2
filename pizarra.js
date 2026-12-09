const STORAGE_KEY = "cancha-viva-tactics-v1";
const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_NAMES = {
  A: ["Michael", "Kobe", "LeBron", "Shaquille", "Charles"],
  B: ["Rival 1", "Rival 2", "Rival 3", "Rival 4", "Rival 5"]
};
const TOOL_GUIDANCE = {
  select: "Selecciona un jugador o el balón y arrástralo para moverlo.",
  movement: "Arrastra desde un jugador hasta su destino para marcar el recorrido.",
  pass: "Arrastra del jugador que pasa hasta quien recibe el balón.",
  defense: "Arrastra para dibujar la rotación defensiva.",
  line: "Arrastra para indicar una dirección o línea táctica.",
  freehand: "Mantén y arrastra para dibujar libremente.",
  screen: "Haz clic en la cancha para colocar una pantalla (T).",
  tag: "Haz clic para poner la siguiente etiqueta táctica (1–4).",
  box: "Arrastra para resaltar una zona de la cancha.",
  eraser: "Haz clic en un trazo, jugador o balón para borrarlo."
};
const DEFAULT_SCENE = {
  players: [
    { team: "A", number: 1, name: "Michael", x: 250, y: 190 },
    { team: "A", number: 2, name: "Kobe", x: 310, y: 140 },
    { team: "A", number: 3, name: "LeBron", x: 310, y: 320 },
    { team: "A", number: 4, name: "Shaquille", x: 390, y: 170 },
    { team: "A", number: 5, name: "Charles", x: 390, y: 290 },
    { team: "B", number: 1, name: "Rival 1", x: 500, y: 190 },
    { team: "B", number: 2, name: "Rival 2", x: 560, y: 140 },
    { team: "B", number: 3, name: "Rival 3", x: 560, y: 320 },
    { team: "B", number: 4, name: "Rival 4", x: 650, y: 170 },
    { team: "B", number: 5, name: "Rival 5", x: 650, y: 290 }
  ],
  ball: { x: 380, y: 230 },
  drawings: [
    { type: "pass", start: { x: 250, y: 190 }, end: { x: 390, y: 170 }, color: "#38bdf8" },
    { type: "pass", start: { x: 310, y: 140 }, end: { x: 450, y: 220 }, color: "#38bdf8" },
    { type: "movement", start: { x: 310, y: 320 }, end: { x: 530, y: 275 }, color: "#22c55e" },
    { type: "defense", start: { x: 500, y: 190 }, end: { x: 405, y: 155 }, color: "#ef4444" },
    { type: "screen", x: 390, y: 230 },
    { type: "tag", x: 268, y: 171, number: 1 },
    { type: "tag", x: 421, y: 185, number: 2 },
    { type: "tag", x: 485, y: 258, number: 3 },
    { type: "tag", x: 335, y: 291, number: 4 }
  ]
};
const svg = document.querySelector("#court");
const courtContent = document.querySelector("#court-content");
const playerLayer = document.querySelector("#players");
const drawingLayer = document.querySelector("#drawings");
const ballLayer = document.querySelector("#ball-layer");
const status = document.querySelector("#board-status");
const toolButtons = Array.from(document.querySelectorAll("[data-tool]"));
let players = [];
let drawings = [];
let ball = null;
let frames = [];
let currentFrame = 0;
let activeTool = "select";
let activeColor = "#22c55e";
let playerSize = 34;
let currentView = "full";
let orientation = "landscape";
let teamAName = "Equipo A";
let teamBName = "Equipo B";
let teamAColor = "#2563eb";
let teamBColor = "#dc2626";
let pointerAction = null;
let playbackTimer = 0;
let messageTimer = 0;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function announce(message) {
  status.textContent = message;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { status.textContent = "Cambios guardados localmente"; }, 2200);
}

function parseTransform(transform) {
  const match = String(transform || "").match(/translate\(\s*([-.\d]+)[ ,]+\s*([-.\d]+)/);
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

function defaultName(team, number) {
  return DEFAULT_NAMES[team][number - 1] || `${team === "A" ? "Jugador" : "Rival"} ${number}`;
}

function normalizePlayer(player) {
  if (!player || !["A", "B"].includes(player.team)) return null;
  const number = Number(player.number);
  if (!Number.isInteger(number) || number < 1) return null;
  const position = Number.isFinite(Number(player.x)) && Number.isFinite(Number(player.y))
    ? { x: Number(player.x), y: Number(player.y) }
    : parseTransform(player.transform);
  if (!position) return null;
  return {
    team: player.team,
    number,
    name: typeof player.name === "string" && player.name.trim() ? player.name.trim() : defaultName(player.team, number),
    x: position.x,
    y: position.y
  };
}

function normalizeDrawing(drawing) {
  const types = ["movement", "pass", "defense", "line", "freehand", "box", "screen", "tag"];
  if (!drawing || !types.includes(drawing.type)) return null;
  const point = (value) => value && Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y))
    ? { x: Number(value.x), y: Number(value.y) }
    : null;
  if (drawing.type === "screen" || drawing.type === "tag") {
    const x = Number(drawing.x);
    const y = Number(drawing.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return drawing.type === "screen"
      ? { type: "screen", x, y }
      : { type: "tag", x, y, number: Math.min(4, Math.max(1, Number(drawing.number) || 1)) };
  }
  const color = /^#[\da-f]{6}$/i.test(drawing.color || "") ? drawing.color : "#22c55e";
  if (drawing.type === "freehand") {
    const points = Array.isArray(drawing.points) ? drawing.points.map(point).filter(Boolean) : [];
    return points.length ? { type: "freehand", color, points, start: points[0], end: points[points.length - 1] } : null;
  }
  const start = point(drawing.start);
  const end = point(drawing.end);
  return start && end ? { type: drawing.type, color, start, end } : null;
}

function normalizeScene(scene) {
  if (!scene || !Array.isArray(scene.players) || !Array.isArray(scene.drawings)) return null;
  const normalizedPlayers = scene.players.map(normalizePlayer).filter(Boolean);
  const normalizedDrawings = scene.drawings.map((drawing) => normalizeDrawing(drawing) || drawing);
  const normalizedBall = scene.ball && Number.isFinite(Number(scene.ball.x)) && Number.isFinite(Number(scene.ball.y))
    ? { x: Number(scene.ball.x), y: Number(scene.ball.y) }
    : null;
  return { players: normalizedPlayers, drawings: normalizedDrawings, ball: normalizedBall };
}

function captureScene() {
  return {
    players: players.map((player) => ({ ...player })),
    ball: ball ? { ...ball } : null,
    drawings: clone(drawings)
  };
}

function makeSvg(tag, attributes) {
  const element = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes || {}).forEach(([name, value]) => element.setAttribute(name, String(value)));
  return element;
}

function createPlayerNode(player) {
  const group = makeSvg("g", {
    class: `player team-${player.team.toLowerCase()}`,
    "data-team": player.team,
    "data-number": player.number,
    transform: `translate(${player.x} ${player.y})`,
    tabindex: "0",
    role: "button",
    "aria-label": `${player.team === "A" ? teamAName : teamBName}, ${player.name}, número ${player.number}`
  });
  const radius = playerSize / 2;
  group.append(makeSvg("circle", { r: radius }));
  const number = makeSvg("text", { class: "player-number", y: 4 });
  number.textContent = player.number;
  const name = makeSvg("text", { class: "player-name", y: radius + 11 });
  name.textContent = player.name;
  const title = makeSvg("title");
  title.textContent = `${player.name} · #${player.number}`;
  group.append(number, name, title);
  return group;
}

function renderPlayers(layer = playerLayer, scenePlayers = players) {
  layer.replaceChildren(...scenePlayers.map(createPlayerNode));
}

function curvePath(drawing) {
  const { start, end } = drawing;
  if (!start || !end) return "";
  const offset = Math.min(42, Math.max(16, Math.hypot(end.x - start.x, end.y - start.y) * 0.18));
  const controlX = (start.x + end.x) / 2;
  const controlY = (start.y + end.y) / 2 - offset;
  return `M ${start.x} ${start.y} Q ${controlX} ${controlY} ${end.x} ${end.y}`;
}

function createDrawingNode(drawing, index) {
  const group = makeSvg("g", { class: "drawing-item", "data-drawing-index": index });
  if (drawing.type === "screen") {
    group.classList.add("screen-marker");
    group.setAttribute("transform", `translate(${drawing.x} ${drawing.y})`);
    const text = makeSvg("text", { x: 0, y: 4 });
    text.textContent = "T";
    group.append(makeSvg("line", { x1: -12, y1: 0, x2: 12, y2: 0 }), text);
    return group;
  }
  if (drawing.type === "tag") {
    group.classList.add("action-tag");
    group.setAttribute("transform", `translate(${drawing.x} ${drawing.y})`);
    group.append(makeSvg("circle", { r: 12 }));
    const text = makeSvg("text", { y: 4 });
    text.textContent = drawing.number;
    group.append(text);
    return group;
  }

  const color = drawing.color || "#22c55e";
  if (drawing.type === "box") {
    const x = Math.min(drawing.start.x, drawing.end.x);
    const y = Math.min(drawing.start.y, drawing.end.y);
    group.append(makeSvg("rect", {
      class: "drawing-box",
      x,
      y,
      width: Math.abs(drawing.end.x - drawing.start.x),
      height: Math.abs(drawing.end.y - drawing.start.y),
      style: `--drawing-color:${color}`
    }));
    return group;
  }

  const path = makeSvg("path", {
    class: `drawing-path drawing-${drawing.type}`,
    style: `--drawing-color:${color}`
  });
  if (drawing.type === "freehand" && Array.isArray(drawing.points) && drawing.points.length) {
    path.setAttribute("d", drawing.points.map((point, pointIndex) => `${pointIndex ? "L" : "M"} ${point.x} ${point.y}`).join(" "));
  } else {
    path.setAttribute("d", drawing.type === "movement" ? curvePath(drawing) : `M ${drawing.start.x} ${drawing.start.y} L ${drawing.end.x} ${drawing.end.y}`);
  }
  group.append(path);
  return group;
}

function renderDrawings(layer = drawingLayer, sceneDrawings = drawings) {
  const nodes = [];
  sceneDrawings.forEach((drawing, index) => {
    const safeDrawing = normalizeDrawing(drawing);
    if (safeDrawing) nodes.push(createDrawingNode(safeDrawing, index));
  });
  layer.replaceChildren(...nodes);
}

function renderBall(layer = ballLayer, sceneBall = ball) {
  layer.replaceChildren();
  if (!sceneBall) return;
  const trail = makeSvg("path", {
    class: "ball-trajectory",
    d: `M ${sceneBall.x - 84} ${sceneBall.y + 22} Q ${sceneBall.x - 50} ${sceneBall.y - 20} ${sceneBall.x - 17} ${sceneBall.y}`
  });
  const token = makeSvg("g", {
    class: "ball-token",
    transform: `translate(${sceneBall.x} ${sceneBall.y})`,
    tabindex: "0",
    role: "button",
    "aria-label": "Balón"
  });
  token.append(
    makeSvg("circle", { class: "ball-surface", r: 13 }),
    makeSvg("path", { class: "ball-seam", d: "M-12 0H12M0-12C-5-7-5 7 0 12M0-12C5-7 5 7 0 12" })
  );
  layer.append(trail, token);
}

function renderScene(scene) {
  const safeScene = normalizeScene(scene);
  if (!safeScene) throw new Error("El fotograma no tiene un formato válido.");
  players = safeScene.players;
  drawings = safeScene.drawings;
  ball = safeScene.ball;
  renderPlayers();
  renderDrawings();
  renderBall();
}

function setCourtView() {
  const [viewBox, transform] = getViewConfiguration();
  svg.setAttribute("viewBox", viewBox);
  courtContent.setAttribute("transform", transform);
  document.querySelector("#court-stage").dataset.orientation = orientation;
  document.querySelector("#court-view-label").textContent = { full: "CANCHA COMPLETA", half: "MEDIA CANCHA", key: "ZONA / ARO" }[currentView];
  document.querySelectorAll("[data-view]").forEach((button) => {
    const selected = button.dataset.view === currentView;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.querySelectorAll(".segmented-control [data-orientation]").forEach((button) => {
    const selected = button.dataset.orientation === orientation;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function applyTeamSettings() {
  document.documentElement.style.setProperty("--team-a", teamAColor);
  document.documentElement.style.setProperty("--team-b", teamBColor);
  document.querySelector("#team-a-name").value = teamAName;
  document.querySelector("#team-b-name").value = teamBName;
  document.querySelector("#team-a-color").value = teamAColor;
  document.querySelector("#team-b-color").value = teamBColor;
  document.querySelector(".team-a-chip").style.setProperty("--chip-color", teamAColor);
  document.querySelector(".team-b-chip").style.setProperty("--chip-color", teamBColor);
  document.querySelector(".team-input-row code").textContent = teamAColor.toUpperCase();
  document.querySelectorAll(".team-input-row code")[1].textContent = teamBColor.toUpperCase();
  renderPlayers();
  renderRoster();
}

function renderRoster() {
  const roster = document.querySelector("#roster-list");
  roster.replaceChildren();
  players.forEach((player) => {
    const row = document.createElement("div");
    row.className = `roster-chip${player.team === "B" ? " team-b" : ""}`;
    const dot = document.createElement("i");
    const label = document.createElement("span");
    label.textContent = `${player.number}. ${player.name}`;
    row.append(dot, label);
    roster.append(row);
  });
}

function updateSize() {
  playerSize = Number(document.querySelector("#player-size").value);
  document.querySelector("#player-size-value").textContent = `${playerSize} px`;
  renderPlayers();
}

function renderTimeline() {
  const list = document.querySelector("#frame-list");
  list.replaceChildren();
  frames.forEach((frame, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "frame-badge";
    button.textContent = index + 1;
    button.dataset.frame = index;
    button.setAttribute("aria-pressed", String(index === currentFrame));
    button.setAttribute("aria-label", `Ir al fotograma ${index + 1}`);
    button.addEventListener("click", () => selectFrame(index));
    list.append(button);
  });
  const counter = `FOTOGRAMA ${String(currentFrame + 1).padStart(2, "0")} / ${String(Math.max(frames.length, 1)).padStart(2, "0")}`;
  document.querySelector("#frame-counter").textContent = counter;
  document.querySelector("#status-frame").textContent = `FOTOGRAMA ${String(currentFrame + 1).padStart(2, "0")}`;
}

function saveCurrentFrame() {
  if (!frames.length) frames.push(captureScene());
  frames[currentFrame] = captureScene();
}

function persistBoard(showMessage = false) {
  saveCurrentFrame();
  const state = {
    version: 2,
    title: document.querySelector("#tactic-title").value.trim() || "Nueva táctica",
    teams: { A: { name: teamAName, color: teamAColor }, B: { name: teamBName, color: teamBColor } },
    playerSize,
    view: currentView,
    orientation,
    activeColor,
    players: clone(players),
    ball: ball ? { ...ball } : null,
    drawings: clone(drawings),
    frames: clone(frames),
    currentFrame
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (showMessage) announce("Táctica guardada en este dispositivo");
  } catch (error) {
    console.error("No se pudo guardar la táctica.", error);
    announce("No se pudo guardar; revisa el espacio disponible");
  }
}

function applyState(state) {
  teamAName = typeof state.teams?.A?.name === "string" && state.teams.A.name !== "Team 1" ? state.teams.A.name : "Equipo A";
  teamBName = typeof state.teams?.B?.name === "string" && state.teams.B.name !== "Team 2" ? state.teams.B.name : "Equipo B";
  teamAColor = /^#[\da-f]{6}$/i.test(state.teams?.A?.color || "") ? state.teams.A.color : "#2563eb";
  teamBColor = /^#[\da-f]{6}$/i.test(state.teams?.B?.color || "") ? state.teams.B.color : "#dc2626";
  const size = Number(state.playerSize);
  playerSize = Number.isFinite(size) ? Math.min(48, Math.max(24, size)) : 34;
  currentView = ["full", "half", "key"].includes(state.view) ? state.view : "full";
  orientation = ["landscape", "portrait"].includes(state.orientation) ? state.orientation : "landscape";
  activeColor = /^#[\da-f]{6}$/i.test(state.activeColor || "") ? state.activeColor : "#22c55e";
  if (typeof state.title === "string" && state.title.trim()) {
    document.querySelector("#tactic-title").value = state.title === "Fast Break - Motion 3"
      ? "Contraataque - Movimiento 3"
      : state.title;
  }
  document.querySelector("#court-tactic-name").textContent = document.querySelector("#tactic-title").value;
  document.querySelector("#player-size").value = playerSize;
  applyTeamSettings();
  updateSize();
  setCourtView();
  document.querySelector("#arrow-active-head").setAttribute("fill", activeColor);
  document.querySelectorAll("[data-color]").forEach((button) => {
    const selected = button.dataset.color === activeColor;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const activeSwatch = document.querySelector(`[data-color="${activeColor}"]`);
  document.querySelector("#active-color-label").textContent = activeSwatch ? activeSwatch.dataset.colorName.toUpperCase() : "VERDE";

  const normalizedPlayers = Array.isArray(state.players) ? state.players.map(normalizePlayer).filter(Boolean) : [];
  let baseScene = {
    players: normalizedPlayers.length ? normalizedPlayers : clone(DEFAULT_SCENE.players),
    ball: state.ball && Number.isFinite(Number(state.ball.x)) && Number.isFinite(Number(state.ball.y))
      ? { x: Number(state.ball.x), y: Number(state.ball.y) }
      : clone(DEFAULT_SCENE.ball),
    drawings: Array.isArray(state.drawings)
      ? state.drawings
      : Array.isArray(state.routes)
        ? state.routes.map((route) => ({
            type: "line",
            color: "#f97316",
            start: { x: Number(route.x1), y: Number(route.y1) },
            end: { x: Number(route.x2), y: Number(route.y2) }
          })).filter((route) => [route.start.x, route.start.y, route.end.x, route.end.y].every(Number.isFinite))
        : clone(DEFAULT_SCENE.drawings)
  };
  baseScene = normalizeScene(baseScene);
  frames = Array.isArray(state.frames) ? state.frames.map(normalizeScene).filter(Boolean) : [];
  if (!frames.length) frames = [baseScene || clone(DEFAULT_SCENE)];
  currentFrame = Math.min(frames.length - 1, Math.max(0, Number(state.currentFrame) || 0));
  renderScene(frames[currentFrame] || baseScene);
  renderRoster();
  renderTimeline();
}

function loadBoard() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    applyState({});
    frames = [captureScene()];
    renderTimeline();
    return;
  }
  try {
    const state = JSON.parse(raw);
    if (!state || typeof state !== "object") throw new Error("Formato de táctica no válido");
    applyState(state);
  } catch (error) {
    console.error("No se pudo cargar la táctica guardada.", error);
    applyState({});
    announce("No se pudo cargar el guardado; se abrió una táctica nueva");
  }
}

function setTool(tool) {
  activeTool = tool;
  toolButtons.forEach((button) => {
    const selected = button.dataset.tool === tool;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  svg.dataset.tool = tool;
  announce(TOOL_GUIDANCE[tool] || "Herramienta seleccionada.");
}

function pointFromEvent(event) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const localPoint = point.matrixTransform(courtContent.getScreenCTM().inverse());
  return { x: localPoint.x, y: localPoint.y };
}

function appendDrawing(type, point) {
  const number = drawings.filter((drawing) => drawing.type === "tag").length % 4 + 1;
  const drawing = type === "screen" || type === "tag"
    ? { type, x: point.x, y: point.y, number }
    : { type, start: { x: point.x, y: point.y }, end: { x: point.x, y: point.y }, color: activeColor, points: type === "freehand" ? [{ x: point.x, y: point.y }] : undefined };
  if (type !== "freehand") delete drawing.points;
  drawings.push(drawing);
  renderDrawings();
  persistBoard();
}

function updatePlayerPosition(element, point) {
  const isPlayer = element.classList.contains("player");
  const margin = isPlayer ? playerSize / 2 + 12 : 14;
  const position = {
    x: Math.max(28 + margin, Math.min(732 - margin, point.x)),
    y: Math.max(24 + margin, Math.min(436 - margin, point.y))
  };
  element.setAttribute("transform", `translate(${position.x} ${position.y})`);
  const player = players.find((item) => item.team === element.dataset.team && String(item.number) === element.dataset.number);
  if (player) {
    player.x = position.x;
    player.y = position.y;
  } else if (ball) {
    ball.x = position.x;
    ball.y = position.y;
  }
}

function drawingDistance(start, end) {
  return Math.hypot(end.x - start.x, end.y - start.y);
}

function eraseElement(target) {
  const drawingElement = target.closest(".drawing-item");
  if (drawingElement) {
    drawings.splice(Number(drawingElement.dataset.drawingIndex), 1);
    renderDrawings();
    persistBoard();
    return true;
  }
  const playerElement = target.closest(".player");
  if (playerElement) {
    players = players.filter((player) => !(player.team === playerElement.dataset.team && String(player.number) === playerElement.dataset.number));
    renderPlayers();
    renderRoster();
    persistBoard();
    return true;
  }
  if (target.closest(".ball-token")) {
    ball = null;
    renderBall();
    persistBoard();
    return true;
  }
  return false;
}

function updateDraft(action, point) {
  if (action.type === "freehand") {
    const last = action.drawing.points[action.drawing.points.length - 1];
    if (drawingDistance(last, point) > 3) action.drawing.points.push({ x: point.x, y: point.y });
  } else {
    action.drawing.end = { x: point.x, y: point.y };
  }
  action.element.replaceWith(createDrawingNode(action.drawing, drawings.length));
  action.element = drawingLayer.lastElementChild;
  action.element.classList.add("is-preview");
}

function onPointerDown(event) {
  if (event.button !== 0) return;
  const playerElement = event.target.closest(".player");
  const ballElement = event.target.closest(".ball-token");
  if (activeTool === "eraser") {
    eraseElement(event.target);
    event.preventDefault();
    return;
  }
  if (activeTool === "select") {
    if (!playerElement && !ballElement) return;
    pointerAction = { type: "move", element: playerElement || ballElement };
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  const start = pointFromEvent(event);
  if (activeTool === "screen" || activeTool === "tag") {
    appendDrawing(activeTool, start);
    event.preventDefault();
    return;
  }
  const allowed = ["movement", "pass", "defense", "line", "freehand", "box"];
  if (!allowed.includes(activeTool)) return;
  const drawing = activeTool === "freehand"
    ? { type: activeTool, start, end: start, color: activeColor, points: [{ x: start.x, y: start.y }] }
    : { type: activeTool, start, end: start, color: activeColor };
  const preview = createDrawingNode(drawing, drawings.length);
  preview.classList.add("is-preview");
  drawingLayer.append(preview);
  pointerAction = { type: "draw", tool: activeTool, start, drawing, element: preview };
  svg.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onPointerMove(event) {
  if (!pointerAction) return;
  const point = pointFromEvent(event);
  if (pointerAction.type === "move") {
    updatePlayerPosition(pointerAction.element, point);
    return;
  }
  updateDraft(pointerAction, point);
}

function onPointerUp() {
  if (!pointerAction) return;
  if (pointerAction.type === "move") {
    if (pointerAction.element.classList.contains("ball-token")) renderBall();
    renderRoster();
    persistBoard();
  } else {
    pointerAction.element.remove();
    const distance = drawingDistance(pointerAction.start, pointerAction.drawing.end);
    if (pointerAction.tool === "freehand" || distance > 7) {
      drawings.push(pointerAction.drawing);
      renderDrawings();
      persistBoard();
    }
  }
  pointerAction = null;
}

function addPlayer(team) {
  const number = players.filter((player) => player.team === team).reduce((max, player) => Math.max(max, player.number), 0) + 1;
  const x = team === "A" ? 240 + (number % 3) * 45 : 500 + (number % 3) * 45;
  const y = 95 + (number % 4) * 70;
  players.push({ team, number, name: defaultName(team, number), x, y });
  renderPlayers();
  renderRoster();
  persistBoard();
  announce(`${team === "A" ? teamAName : teamBName}: jugador ${number} añadido`);
}

function selectFrame(index, saveCurrent = true) {
  if (index < 0 || index >= frames.length) return;
  if (playbackTimer) stopPlayback();
  if (saveCurrent) saveCurrentFrame();
  currentFrame = index;
  renderScene(frames[currentFrame]);
  renderTimeline();
  persistBoard();
}

function addFrame() {
  if (playbackTimer) stopPlayback();
  saveCurrentFrame();
  frames.push(captureScene());
  currentFrame = frames.length - 1;
  renderTimeline();
  persistBoard();
  announce(`Fotograma ${currentFrame + 1} añadido`);
}

function stopPlayback() {
  clearInterval(playbackTimer);
  playbackTimer = 0;
  const button = document.querySelector("#play-animation");
  button.textContent = "▶";
  button.classList.remove("is-playing");
  button.setAttribute("aria-label", "Reproducir animación");
}

function playNextFrame() {
  if (frames.length < 2) return;
  currentFrame = (currentFrame + 1) % frames.length;
  renderScene(frames[currentFrame]);
  renderTimeline();
}

function togglePlayback() {
  if (playbackTimer) {
    stopPlayback();
    persistBoard();
    return;
  }
  if (frames.length < 2) {
    announce("Añade al menos dos fotogramas para reproducir");
    return;
  }
  const speed = Number(document.querySelector("#playback-speed").value);
  playbackTimer = setInterval(playNextFrame, 900 / speed);
  const button = document.querySelector("#play-animation");
  button.textContent = "Ⅱ";
  button.classList.add("is-playing");
  button.setAttribute("aria-label", "Pausar animación");
}

function updateSpeedLabel() {
  const speed = Number(document.querySelector("#playback-speed").value);
  document.querySelector("#speed-value").textContent = `${speed}×`;
  if (playbackTimer) {
    stopPlayback();
    togglePlayback();
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function safeFilename(extension) {
  const base = document.querySelector("#tactic-title").value.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "tactica";
  return `${base}.${extension}`;
}

function decorateSvgForExport(targetSvg, scene) {
  const targetContent = targetSvg.querySelector("#court-content");
  targetSvg.setAttribute("xmlns", SVG_NS);
  const [viewBox, transform] = getViewConfiguration();
  targetSvg.setAttribute("viewBox", viewBox);
  const [, , viewWidth, viewHeight] = viewBox.split(/\s+/).map(Number);
  targetSvg.setAttribute("width", viewWidth * 2);
  targetSvg.setAttribute("height", viewHeight * 2);
  targetContent.setAttribute("transform", transform);
  renderPlayers(targetSvg.querySelector("#players"), scene.players);
  renderDrawings(targetSvg.querySelector("#drawings"), scene.drawings);
  renderBall(targetSvg.querySelector("#ball-layer"), scene.ball);
  const embeddedStyles = makeSvg("style");
  embeddedStyles.textContent = `
    .court-floor{fill:url(#wood-grain);stroke:#f3ca96;stroke-width:3}.court-paint{fill:#ea7a36;fill-opacity:.38}
    .court-lines{fill:none;stroke:#fff8eb;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}.court-lines .backboard{stroke-width:4}
    .player{filter:url(#token-shadow)}.player.team-a circle{fill:${teamAColor};stroke:#dbeafe;stroke-width:2.5}.player.team-b circle{fill:${teamBColor};stroke:#fee2e2;stroke-width:2.5}
    .player-number{fill:#fff;font-size:10px;font-weight:900;text-anchor:middle}.player-name{fill:#fff;stroke:#11182788;stroke-width:2.4px;paint-order:stroke;font-size:8px;font-weight:750;text-anchor:middle}
    .ball-token{filter:url(#token-shadow)}.ball-surface{fill:#f97316;stroke:#fff0dc;stroke-width:1.5}.ball-seam{fill:none;stroke:#6d2d0b;stroke-width:1.5}
    .ball-trajectory{fill:none;stroke:#fb923c;stroke-width:3;stroke-dasharray:2 8;stroke-linecap:round}
    .drawing-path{fill:none;stroke:var(--drawing-color,#22c55e);stroke-width:4;stroke-linecap:round;stroke-linejoin:round}.drawing-movement{marker-end:url(#arrow-active)}.drawing-pass{stroke:#38bdf8;stroke-dasharray:8 7;marker-end:url(#arrow-blue)}.drawing-defense{stroke:#ef4444;stroke-dasharray:7 5;marker-end:url(#arrow-red)}.drawing-line{marker-end:url(#arrow-active)}
    .drawing-box{fill:#fb923c18;stroke:var(--drawing-color,#fb923c);stroke-width:3;stroke-dasharray:7 5}.screen-marker line{stroke:#facc15;stroke-width:5}.screen-marker text{fill:#facc15;font-size:22px;font-weight:900;text-anchor:middle}.action-tag circle{fill:#facc15;stroke:#fff8c5;stroke-width:2}.action-tag text{fill:#29210b;font-size:11px;font-weight:900;text-anchor:middle}
  `;
  const activeArrowHead = targetSvg.querySelector("#arrow-active-head");
  if (activeArrowHead) activeArrowHead.setAttribute("fill", activeColor);
  targetSvg.prepend(embeddedStyles);
  return targetSvg;
}

function getViewConfiguration() {
  const portrait = orientation === "portrait";
  const views = portrait
    ? { full: ["0 0 460 760", "translate(460 0) rotate(90)"], half: ["0 0 460 380", "translate(460 0) rotate(90)"], key: ["80 0 300 220", "translate(460 0) rotate(90)"] }
    : { full: ["0 0 760 460", ""], half: ["0 0 380 460", ""], key: ["0 80 220 300", ""] };
  return views[currentView] || views.full;
}

function createSvgBlob(scene = captureScene()) {
  const exported = decorateSvgForExport(svg.cloneNode(true), scene);
  return new Blob([new XMLSerializer().serializeToString(exported)], { type: "image/svg+xml;charset=utf-8" });
}

function exportSvg() {
  downloadBlob(createSvgBlob(), safeFilename("svg"));
  announce("SVG exportado");
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo procesar la imagen de la cancha.")); };
    image.src = url;
  });
}

async function exportPng() {
  try {
    const image = await loadImageFromBlob(createSvgBlob());
    const canvas = document.createElement("canvas");
    canvas.width = 1520;
    canvas.height = Math.round(canvas.width * image.height / image.width);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("El navegador no pudo crear el lienzo PNG.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("No se pudo generar el archivo PNG.");
    downloadBlob(blob, safeFilename("png"));
    announce("PNG exportado");
  } catch (error) {
    console.error("No se pudo exportar PNG.", error);
    announce(error.message || "No se pudo exportar PNG");
  }
}

function exportJson() {
  persistBoard();
  const state = JSON.parse(localStorage.getItem(STORAGE_KEY));
  downloadBlob(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }), safeFilename("json"));
  announce("Táctica exportada como JSON");
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function exportVideo() {
  if (!window.MediaRecorder || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    announce("Este navegador no permite exportar vídeo; usa SVG o PNG");
    return;
  }
  const sceneFrames = frames.length ? frames : [captureScene()];
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  const [, , viewWidth, viewHeight] = getViewConfiguration()[0].split(/\s+/).map(Number);
  canvas.height = Math.round(canvas.width * viewHeight / viewWidth);
  const context = canvas.getContext("2d");
  if (!context) {
    announce("No se pudo crear el vídeo");
    return;
  }
  const stream = canvas.captureStream(24);
  const chunks = [];
  let recorder;
  try {
    recorder = new MediaRecorder(stream);
    const recording = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = (event) => reject(event.error || new Error("Falló la grabación del video."));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    });
    recorder.start();
    for (const frame of sceneFrames) {
      const image = await loadImageFromBlob(createSvgBlob(frame));
      context.fillStyle = "#111318";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      await delay(850 / Number(document.querySelector("#playback-speed").value));
    }
    recorder.stop();
    const video = await recording;
    downloadBlob(video, safeFilename("webm"));
    announce("Vídeo WebM exportado");
  } catch (error) {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    console.error("No se pudo exportar el vídeo.", error);
    announce(error.message || "No se pudo exportar el vídeo");
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

function resetBoard() {
  if (!window.confirm("¿Reiniciar la pizarra? Se eliminarán los cambios guardados en este dispositivo.")) return;
  stopPlayback();
  localStorage.removeItem(STORAGE_KEY);
  document.querySelector("#tactic-title").value = "Contraataque - Movimiento 3";
  document.querySelector("#court-tactic-name").textContent = "Contraataque - Movimiento 3";
  teamAName = "Equipo A";
  teamBName = "Equipo B";
  teamAColor = "#2563eb";
  teamBColor = "#dc2626";
  playerSize = 34;
  currentView = "full";
  orientation = "landscape";
  activeColor = "#22c55e";
  document.querySelector("#player-size").value = playerSize;
  players = clone(DEFAULT_SCENE.players);
  drawings = [];
  ball = clone(DEFAULT_SCENE.ball);
  frames = [captureScene()];
  currentFrame = 0;
  applyTeamSettings();
  updateSize();
  setCourtView();
  renderScene(frames[0]);
  renderRoster();
  renderTimeline();
  setTool("select");
  document.querySelector("#arrow-active-head").setAttribute("fill", activeColor);
  document.querySelectorAll("[data-color]").forEach((button) => {
    const selected = button.dataset.color === activeColor;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.querySelector("#active-color-label").textContent = "VERDE";
  persistBoard(true);
}

function importTactic(file) {
  if (!file) return;
  stopPlayback();
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const state = JSON.parse(String(reader.result));
      if (!state || typeof state !== "object") throw new Error("El archivo no contiene una táctica válida.");
      applyState(state);
      persistBoard();
      announce("Táctica cargada");
    } catch (error) {
      console.error("No se pudo importar la táctica.", error);
      announce(error.message || "No se pudo cargar el archivo");
    }
  };
  reader.onerror = () => announce("No se pudo leer el archivo seleccionado");
  reader.readAsText(file);
}

function updateTitle() {
  document.querySelector("#court-tactic-name").textContent = document.querySelector("#tactic-title").value.trim() || "Nueva táctica";
  persistBoard();
}

function updateTeamName(team, value) {
  if (team === "A") teamAName = value.trim() || "Equipo A";
  else teamBName = value.trim() || "Equipo B";
  applyTeamSettings();
  persistBoard();
}

function updateTeamColor(team, value) {
  if (team === "A") teamAColor = value;
  else teamBColor = value;
  applyTeamSettings();
  persistBoard();
}

function toggleInspector() {
  const inspector = document.querySelector("#inspector");
  const workbench = document.querySelector(".workbench");
  const collapsed = inspector.classList.toggle("is-collapsed");
  workbench.classList.toggle("is-collapsed", collapsed);
  document.querySelector("#toggle-inspector").setAttribute("aria-expanded", String(!collapsed));
}

svg.addEventListener("pointerdown", onPointerDown);
svg.addEventListener("pointermove", onPointerMove);
svg.addEventListener("pointerup", onPointerUp);
svg.addEventListener("pointercancel", onPointerUp);
toolButtons.forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
document.querySelectorAll("[data-color]").forEach((button) => {
  button.addEventListener("click", () => {
    activeColor = button.dataset.color;
    document.querySelector("#arrow-active-head").setAttribute("fill", activeColor);
    document.querySelectorAll("[data-color]").forEach((swatch) => {
      const selected = swatch === button;
      swatch.classList.toggle("is-selected", selected);
      swatch.setAttribute("aria-pressed", String(selected));
    });
    document.querySelector("#active-color-label").textContent = button.dataset.colorName.toUpperCase();
    persistBoard();
  });
});
document.querySelector("#add-home").addEventListener("click", () => addPlayer("A"));
document.querySelector("#add-away").addEventListener("click", () => addPlayer("B"));
document.querySelector("#add-ball").addEventListener("click", () => {
  ball = { x: 380, y: 230 };
  renderBall();
  persistBoard();
  announce("Balón centrado; arrástralo a la cancha");
});
document.querySelector("#clear-drawings").addEventListener("click", () => {
  drawings = [];
  renderDrawings();
  persistBoard();
  announce("Trazos eliminados");
});
document.querySelector("#prev-frame").addEventListener("click", () => selectFrame(currentFrame - 1));
document.querySelector("#next-frame").addEventListener("click", () => selectFrame(currentFrame + 1));
document.querySelector("#add-frame").addEventListener("click", addFrame);
document.querySelector("#play-animation").addEventListener("click", togglePlayback);
document.querySelector("#playback-speed").addEventListener("input", updateSpeedLabel);
document.querySelector("#save-board-top").addEventListener("click", () => persistBoard(true));
document.querySelector("#save-board-side").addEventListener("click", () => persistBoard(true));
document.querySelector("#save-board-side-action").addEventListener("click", () => persistBoard(true));
document.querySelector("#export-svg").addEventListener("click", exportSvg);
document.querySelector("#export-png").addEventListener("click", exportPng);
document.querySelector("#export-video").addEventListener("click", exportVideo);
document.querySelector("#sync-board").addEventListener("click", exportJson);
document.querySelector("#export-tactic").addEventListener("click", exportJson);
document.querySelector("#reset-board").addEventListener("click", resetBoard);
document.querySelector("#load-tactic").addEventListener("click", () => document.querySelector("#import-file").click());
document.querySelector("#import-file").addEventListener("change", (event) => {
  importTactic(event.target.files[0]);
  event.target.value = "";
});
document.querySelector("#tactic-title").addEventListener("change", updateTitle);
document.querySelector("#team-a-name").addEventListener("change", (event) => updateTeamName("A", event.target.value));
document.querySelector("#team-b-name").addEventListener("change", (event) => updateTeamName("B", event.target.value));
document.querySelector("#team-a-color").addEventListener("input", (event) => updateTeamColor("A", event.target.value));
document.querySelector("#team-b-color").addEventListener("input", (event) => updateTeamColor("B", event.target.value));
document.querySelector("#player-size").addEventListener("input", () => { updateSize(); persistBoard(); });
document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  setCourtView();
  persistBoard();
}));
document.querySelectorAll(".segmented-control [data-orientation]").forEach((button) => button.addEventListener("click", () => {
  orientation = button.dataset.orientation;
  setCourtView();
  persistBoard();
}));
document.querySelector("#toggle-inspector").addEventListener("click", toggleInspector);
document.querySelector("#undo-drawing").addEventListener("click", () => {
  if (!drawings.length) return;
  drawings.pop();
  renderDrawings();
  persistBoard();
});
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    persistBoard(true);
  }
  if (event.key === "Escape") setTool("select");
});

const initialState = localStorage.getItem(STORAGE_KEY);
if (initialState) {
  loadBoard();
} else {
  applyState({});
}
