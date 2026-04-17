const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const difficultyEl = document.getElementById("difficulty");
const timePresetEl = document.getElementById("timePreset");
const playerSideEl = document.getElementById("playerSide");
const newGameBtn = document.getElementById("newGameBtn");
const undoBtn = document.getElementById("undoBtn");
const redTimerEl = document.getElementById("redTimer");
const blackTimerEl = document.getElementById("blackTimer");
const redTimerLabelEl = document.getElementById("redTimerLabel");
const blackTimerLabelEl = document.getElementById("blackTimerLabel");
const resultModal = document.getElementById("resultModal");
const resultTitle = document.getElementById("resultTitle");
const resultDesc = document.getElementById("resultDesc");
const resultRestartBtn = document.getElementById("resultRestartBtn");
const reviewBtn = document.getElementById("reviewBtn");
const reviewPanelEl = document.getElementById("reviewPanel");
const reviewInfoEl = document.getElementById("reviewInfo");
const reviewPrevBtn = document.getElementById("reviewPrevBtn");
const reviewNextBtn = document.getElementById("reviewNextBtn");
const reviewExitBtn = document.getElementById("reviewExitBtn");

const BOARD_ROWS = 10;
const BOARD_COLS = 9;
const MARGIN = 60;
const CELL = 75;

const TEXT = {
  red: "\u7ea2\u65b9",
  black: "\u9ed1\u65b9",
  riverA: "\u695a\u6cb3",
  riverB: "\u6c49\u754c",
};

const PIECE_TEXT = {
  rk: "\u5e05",
  ra: "\u4ed5",
  rb: "\u76f8",
  rn: "\u9a6c",
  rr: "\u8f66",
  rc: "\u70ae",
  rp: "\u5175",
  bk: "\u5c06",
  ba: "\u58eb",
  bb: "\u8c61",
  bn: "\u9a6c",
  br: "\u8f66",
  bc: "\u70ae",
  bp: "\u5352",
};

const PIECE_VALUE = { k: 10000, a: 120, b: 120, n: 320, r: 640, c: 360, p: 80 };
const DIFFICULTY_CFG = {
  1: { depth: 1, blunderRate: 0.55, jitter: 60 },
  2: { depth: 2, blunderRate: 0.35, jitter: 35 },
  3: { depth: 2, blunderRate: 0.16, jitter: 15 },
  4: { depth: 3, blunderRate: 0.08, jitter: 5 },
  5: { depth: 4, blunderRate: 0, jitter: 0 },
};

let state = createInitialState();
let timerInterval = null;
let audioCtx = null;
let bgmLoopTimer = null;

function createInitialBoard() {
  const b = Array.from({ length: BOARD_ROWS }, () => Array(BOARD_COLS).fill(null));
  const set = (r, c, piece) => (b[r][c] = piece);
  ["r", "n", "b", "a", "k", "a", "b", "n", "r"].forEach((t, c) => set(0, c, "b" + t));
  set(2, 1, "bc");
  set(2, 7, "bc");
  [0, 2, 4, 6, 8].forEach((c) => set(3, c, "bp"));
  ["r", "n", "b", "a", "k", "a", "b", "n", "r"].forEach((t, c) => set(9, c, "r" + t));
  set(7, 1, "rc");
  set(7, 7, "rc");
  [0, 2, 4, 6, 8].forEach((c) => set(6, c, "rp"));
  return b;
}

function createInitialState() {
  const humanSide = playerSideEl.value;
  return {
    board: createInitialBoard(),
    turn: "r",
    humanSide,
    aiSide: enemy(humanSide),
    selected: null,
    legalTargets: [],
    lastMove: null,
    gameOver: false,
    isThinking: false,
    replayMode: false,
    replayIndex: 0,
    liveBoardBeforeReplay: null,
    moveHistory: [],
    recordBoards: [createInitialBoard()],
    remaining: { r: Number(timePresetEl.value || 300), b: Number(timePresetEl.value || 300) },
    lastTick: Date.now(),
  };
}

function sideLabel(side) {
  return side === "r" ? TEXT.red : TEXT.black;
}

function refreshTimerOwnerLabels() {
  redTimerLabelEl.textContent = state.humanSide === "r" ? "\u7ea2\u65b9\uff08\u4f60\uff09" : "\u7ea2\u65b9\uff08AI\uff09";
  blackTimerLabelEl.textContent = state.humanSide === "b" ? "\u9ed1\u65b9\uff08\u4f60\uff09" : "\u9ed1\u65b9\uff08AI\uff09";
}

function isFlipped() {
  return state.humanSide === "b";
}

function toViewPos(r, c) {
  if (!isFlipped()) return [r, c];
  return [9 - r, 8 - c];
}

function fromViewPos(r, c) {
  if (!isFlipped()) return [r, c];
  return [9 - r, 8 - c];
}

function cloneBoard(board) {
  return board.map((row) => [...row]);
}
function inBoard(r, c) {
  return r >= 0 && r < BOARD_ROWS && c >= 0 && c < BOARD_COLS;
}
function getSide(piece) {
  return piece ? piece[0] : null;
}
function enemy(side) {
  return side === "r" ? "b" : "r";
}
function inPalace(side, r, c) {
  if (c < 3 || c > 5) return false;
  return side === "r" ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
}
function crossedRiver(side, r) {
  return side === "r" ? r <= 4 : r >= 5;
}

function locateKing(board, side) {
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    for (let c = 0; c < BOARD_COLS; c += 1) {
      if (board[r][c] === side + "k") return [r, c];
    }
  }
  return null;
}

function kingsFacing(board) {
  const red = locateKing(board, "r");
  const black = locateKing(board, "b");
  if (!red || !black || red[1] !== black[1]) return false;
  for (let r = Math.min(red[0], black[0]) + 1; r < Math.max(red[0], black[0]); r += 1) {
    if (board[r][red[1]]) return false;
  }
  return true;
}

function pseudoMovesForPiece(board, r, c) {
  const piece = board[r][c];
  if (!piece) return [];
  const side = piece[0];
  const type = piece[1];
  const moves = [];
  const push = (nr, nc) => {
    if (!inBoard(nr, nc)) return;
    const target = board[nr][nc];
    if (!target || getSide(target) !== side) moves.push({ from: [r, c], to: [nr, nc], capture: target || null });
  };

  if (type === "k") {
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
    ];
    dirs.forEach(([dr, dc]) => {
      const nr = r + dr;
      const nc = c + dc;
      if (inPalace(side, nr, nc)) push(nr, nc);
    });
  } else if (type === "a") {
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([dr, dc]) => {
      const nr = r + dr;
      const nc = c + dc;
      if (inPalace(side, nr, nc)) push(nr, nc);
    });
  } else if (type === "b") {
    [[2, 2], [2, -2], [-2, 2], [-2, -2]].forEach(([dr, dc]) => {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBoard(nr, nc)) return;
      if ((side === "r" && nr < 5) || (side === "b" && nr > 4)) return;
      if (!board[r + dr / 2][c + dc / 2]) push(nr, nc);
    });
  } else if (type === "n") {
    const patterns = [
      { leg: [1, 0], dst: [2, 1] }, { leg: [1, 0], dst: [2, -1] },
      { leg: [-1, 0], dst: [-2, 1] }, { leg: [-1, 0], dst: [-2, -1] },
      { leg: [0, 1], dst: [1, 2] }, { leg: [0, 1], dst: [-1, 2] },
      { leg: [0, -1], dst: [1, -2] }, { leg: [0, -1], dst: [-1, -2] },
    ];
    patterns.forEach(({ leg, dst }) => {
      const legR = r + leg[0];
      const legC = c + leg[1];
      if (inBoard(legR, legC) && !board[legR][legC]) push(r + dst[0], c + dst[1]);
    });
  } else if (type === "r" || type === "c") {
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
      let nr = r + dr;
      let nc = c + dc;
      if (type === "r") {
        while (inBoard(nr, nc)) {
          if (!board[nr][nc]) moves.push({ from: [r, c], to: [nr, nc], capture: null });
          else {
            if (getSide(board[nr][nc]) !== side) moves.push({ from: [r, c], to: [nr, nc], capture: board[nr][nc] });
            break;
          }
          nr += dr;
          nc += dc;
        }
      } else {
        let jumped = false;
        while (inBoard(nr, nc)) {
          if (!jumped) {
            if (!board[nr][nc]) moves.push({ from: [r, c], to: [nr, nc], capture: null });
            else jumped = true;
          } else if (board[nr][nc]) {
            if (getSide(board[nr][nc]) !== side) moves.push({ from: [r, c], to: [nr, nc], capture: board[nr][nc] });
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    });
  } else if (type === "p") {
    const f = side === "r" ? -1 : 1;
    push(r + f, c);
    if (crossedRiver(side, r)) {
      push(r, c - 1);
      push(r, c + 1);
    }
  }
  return moves;
}

function isInCheck(board, side) {
  const kingPos = locateKing(board, side);
  if (!kingPos) return true;
  const opp = enemy(side);
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    for (let c = 0; c < BOARD_COLS; c += 1) {
      const p = board[r][c];
      if (p && getSide(p) === opp) {
        if (pseudoMovesForPiece(board, r, c).some((m) => m.to[0] === kingPos[0] && m.to[1] === kingPos[1])) return true;
      }
    }
  }
  return kingsFacing(board);
}

function applyMoveOnBoard(board, move) {
  board[move.to[0]][move.to[1]] = board[move.from[0]][move.from[1]];
  board[move.from[0]][move.from[1]] = null;
}

function legalMoves(board, side) {
  const moves = [];
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    for (let c = 0; c < BOARD_COLS; c += 1) {
      const p = board[r][c];
      if (!p || getSide(p) !== side) continue;
      pseudoMovesForPiece(board, r, c).forEach((mv) => {
        const sim = cloneBoard(board);
        applyMoveOnBoard(sim, mv);
        if (!kingsFacing(sim) && !isInCheck(sim, side)) moves.push(mv);
      });
    }
  }
  return moves;
}

function drawBoard() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();
  if (state.lastMove) {
    paintCell(state.lastMove.from[0], state.lastMove.from[1], "rgba(90,180,255,0.28)");
    paintCell(state.lastMove.to[0], state.lastMove.to[1], "rgba(90,180,255,0.28)");
  }
  if (state.selected) paintCell(state.selected[0], state.selected[1], "rgba(255,194,67,0.34)");
  state.legalTargets.forEach((m) => drawTarget(m.to[0], m.to[1]));
  drawPieces();
}

function drawGrid() {
  ctx.save();
  ctx.strokeStyle = "#14253c";
  ctx.lineWidth = 3;
  for (let c = 0; c < BOARD_COLS; c += 1) {
    const x = MARGIN + c * CELL;
    if (c === 0 || c === BOARD_COLS - 1) {
      ctx.beginPath();
      ctx.moveTo(x, MARGIN);
      ctx.lineTo(x, MARGIN + 9 * CELL);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, MARGIN);
      ctx.lineTo(x, MARGIN + 4 * CELL);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, MARGIN + 5 * CELL);
      ctx.lineTo(x, MARGIN + 9 * CELL);
      ctx.stroke();
    }
  }
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    const y = MARGIN + r * CELL;
    ctx.beginPath();
    ctx.moveTo(MARGIN, y);
    ctx.lineTo(MARGIN + 8 * CELL, y);
    ctx.stroke();
  }
  drawPalace(0, 3);
  drawPalace(7, 3);
  ctx.fillStyle = "#111";
  ctx.font = "bold 52px 'Kaiti SC','STKaiti','KaiTi','SimSun',serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(TEXT.riverA, MARGIN + CELL * 2, MARGIN + CELL * 4.5);
  ctx.fillText(TEXT.riverB, MARGIN + CELL * 6, MARGIN + CELL * 4.5);
  ctx.restore();
}

function drawPalace(row, col) {
  const x = MARGIN + col * CELL;
  const y = MARGIN + row * CELL;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 2 * CELL, y + 2 * CELL);
  ctx.moveTo(x + 2 * CELL, y);
  ctx.lineTo(x, y + 2 * CELL);
  ctx.stroke();
}

function drawPieces() {
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    for (let c = 0; c < BOARD_COLS; c += 1) {
      const piece = state.board[r][c];
      if (!piece) continue;
      const [vr, vc] = toViewPos(r, c);
      const x = MARGIN + vc * CELL;
      const y = MARGIN + vr * CELL;
      const side = piece[0];
      ctx.save();
      ctx.beginPath();
      ctx.fillStyle = "#d9a767";
      ctx.strokeStyle = "#6e421e";
      ctx.lineWidth = 3;
      ctx.arc(x, y, 33, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = side === "r" ? "#c4381d" : "#131313";
      ctx.font = "bold 43px 'Kaiti SC','STKaiti','KaiTi','SimSun',serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(PIECE_TEXT[piece], x, y + 1);
      ctx.restore();
    }
  }
}

function paintCell(r, c, color) {
  const [vr, vc] = toViewPos(r, c);
  const x = MARGIN + vc * CELL;
  const y = MARGIN + vr * CELL;
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(x - CELL / 2 + 4, y - CELL / 2 + 4, CELL - 8, CELL - 8);
  ctx.restore();
}

function drawTarget(r, c) {
  const [vr, vc] = toViewPos(r, c);
  const x = MARGIN + vc * CELL;
  const y = MARGIN + vr * CELL;
  ctx.save();
  ctx.beginPath();
  ctx.fillStyle = "rgba(73,139,236,0.35)";
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function toBoardPosition(mouseX, mouseY) {
  const viewCol = Math.round((mouseX - MARGIN) / CELL);
  const viewRow = Math.round((mouseY - MARGIN) / CELL);
  if (!inBoard(viewRow, viewCol)) return null;
  const x = MARGIN + viewCol * CELL;
  const y = MARGIN + viewRow * CELL;
  if (Math.abs(mouseX - x) > CELL * 0.47 || Math.abs(mouseY - y) > CELL * 0.47) return null;
  return fromViewPos(viewRow, viewCol);
}

function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function updateTimersUI() {
  redTimerEl.textContent = formatTime(state.remaining.r);
  blackTimerEl.textContent = formatTime(state.remaining.b);
  redTimerEl.classList.toggle("active", state.turn === "r" && !state.gameOver);
  blackTimerEl.classList.toggle("active", state.turn === "b" && !state.gameOver);
  redTimerEl.classList.toggle("danger", state.remaining.r <= 20);
  blackTimerEl.classList.toggle("danger", state.remaining.b <= 20);
}

function updateReviewPanel() {
  if (!state.replayMode) {
    reviewPanelEl.classList.add("hidden");
    return;
  }
  reviewPanelEl.classList.remove("hidden");
  const total = Math.max(1, state.recordBoards.length);
  reviewInfoEl.textContent = `?? ${state.replayIndex + 1} / ${total}`;
  reviewPrevBtn.disabled = state.replayIndex <= 0;
  reviewNextBtn.disabled = state.replayIndex >= total - 1;
}

function snapshotState() {
  return {
    board: cloneBoard(state.board),
    turn: state.turn,
    remaining: { ...state.remaining },
    gameOver: state.gameOver,
    lastMove: state.lastMove ? { from: [...state.lastMove.from], to: [...state.lastMove.to] } : null,
    status: statusEl.textContent,
    replayMode: state.replayMode,
    replayIndex: state.replayIndex,
    recordBoards: state.recordBoards.map((b) => cloneBoard(b)),
  };
}

function restoreSnapshot(snap) {
  state.board = cloneBoard(snap.board);
  state.turn = snap.turn;
  state.remaining = { ...snap.remaining };
  state.gameOver = snap.gameOver;
  state.lastMove = snap.lastMove;
  state.replayMode = snap.replayMode || false;
  state.replayIndex = snap.replayIndex || 0;
  state.recordBoards = snap.recordBoards ? snap.recordBoards.map((b) => cloneBoard(b)) : [cloneBoard(state.board)];
  state.selected = null;
  state.legalTargets = [];
  state.isThinking = false;
  state.liveBoardBeforeReplay = null;
  setStatus(snap.status);
  hideResult();
  updateReviewPanel();
  drawBoard();
  updateTimersUI();
}

function setStatus(msg) {
  statusEl.textContent = msg;
}

function showResult(winnerSide, reason) {
  resultTitle.textContent = "\u5bf9\u5c40\u7ed3\u675f";
  resultDesc.textContent = `${sideLabel(winnerSide)}\u80dc\u5229\uff08${reason}\uff09`;
  resultModal.classList.remove("hidden");
}

function hideResult() {
  resultModal.classList.add("hidden");
}

function endGame(winnerSide, reason) {
  state.gameOver = true;
  stopBackgroundMusic();
  setStatus(`${sideLabel(winnerSide)}\u80dc\u5229\uff1a${reason}`);
  playSound(reason === "\u8d85\u65f6\u5224\u8d1f" ? "timeout" : "win");
  showResult(winnerSide, reason);
}

function tickTimer() {
  if (state.gameOver) return;
  if (state.replayMode) {
    state.lastTick = Date.now();
    return;
  }
  const now = Date.now();
  const dt = (now - state.lastTick) / 1000;
  state.lastTick = now;
  state.remaining[state.turn] -= dt;
  if (state.remaining[state.turn] <= 0) {
    state.remaining[state.turn] = 0;
    endGame(enemy(state.turn), "\u8d85\u65f6\u5224\u8d1f");
  }
  updateTimersUI();
}

function startTimerLoop() {
  if (timerInterval) clearInterval(timerInterval);
  state.lastTick = Date.now();
  timerInterval = setInterval(tickTimer, 250);
}

function concludeAfterMove(movedSide) {
  const toMove = enemy(movedSide);
  const moves = legalMoves(state.board, toMove);
  const checked = isInCheck(state.board, toMove);
  if (!moves.length) {
    endGame(movedSide, checked ? "\u5c06\u6b7b" : "\u56f0\u6bd9");
    return;
  }
  if (checked) {
    setStatus(`${sideLabel(toMove)}\u88ab\u5c06\u519b\uff01`);
    playSound("check");
  } else {
    setStatus(`${sideLabel(toMove)}\u884c\u68cb`);
  }
}

function commitMove(move, movedSide) {
  state.moveHistory.push(snapshotState());
  const captured = state.board[move.to[0]][move.to[1]];
  applyMoveOnBoard(state.board, move);
  state.recordBoards.push(cloneBoard(state.board));
  state.lastMove = move;
  state.turn = enemy(movedSide);
  state.selected = null;
  state.legalTargets = [];
  drawBoard();
  updateTimersUI();
  playSound(captured ? "capture" : "move");
  concludeAfterMove(movedSide);
}

function evaluateBoard(board) {
  let score = 0;
  for (let r = 0; r < BOARD_ROWS; r += 1) {
    for (let c = 0; c < BOARD_COLS; c += 1) {
      const p = board[r][c];
      if (!p) continue;
      const side = p[0];
      const type = p[1];
      let val = PIECE_VALUE[type];
      if (type === "p") {
        if (crossedRiver(side, r)) val += 35;
        val += (side === "b" ? r : 9 - r) * 3;
      }
      if (type === "r" || type === "c") val += Math.min(c, 8 - c) * 3;
      score += side === "b" ? val : -val;
    }
  }
  return score;
}

function orderedMoves(moves) {
  return [...moves].sort((a, b) => (b.capture ? PIECE_VALUE[b.capture[1]] : 0) - (a.capture ? PIECE_VALUE[a.capture[1]] : 0));
}

function negamax(board, side, depth, alpha, beta) {
  const moves = legalMoves(board, side);
  if (!depth || !moves.length) {
    if (!moves.length) {
      if (isInCheck(board, side)) return -99999 + (4 - depth);
      return -40000;
    }
    const v = evaluateBoard(board);
    return side === "b" ? v : -v;
  }
  let best = -Infinity;
  for (const mv of orderedMoves(moves)) {
    const sim = cloneBoard(board);
    applyMoveOnBoard(sim, mv);
    const val = -negamax(sim, enemy(side), depth - 1, -beta, -alpha);
    best = Math.max(best, val);
    alpha = Math.max(alpha, val);
    if (alpha >= beta) break;
  }
  return best;
}

function chooseAIMove(side) {
  const cfg = DIFFICULTY_CFG[Number(difficultyEl.value)] || DIFFICULTY_CFG[3];
  const moves = legalMoves(state.board, side);
  if (!moves.length) return null;
  const scored = moves.map((mv) => {
    const sim = cloneBoard(state.board);
    applyMoveOnBoard(sim, mv);
    const score = -negamax(sim, enemy(side), cfg.depth - 1, -Infinity, Infinity) + Math.random() * cfg.jitter;
    return { mv, score };
  });
  scored.sort((a, b) => b.score - a.score);
  if (Math.random() < cfg.blunderRate && scored.length > 1) {
    const choices = scored.slice(1, Math.min(scored.length, 6));
    return choices[Math.floor(Math.random() * choices.length)].mv;
  }
  return scored[0].mv;
}

function maybeAiTurn() {
  if (state.gameOver || state.turn !== state.aiSide) return;
  state.isThinking = true;
  setStatus(`${sideLabel(state.aiSide)}\u601d\u8003\u4e2d...`);
  setTimeout(() => {
    if (state.gameOver || state.turn !== state.aiSide) {
      state.isThinking = false;
      return;
    }
    const mv = chooseAIMove(state.aiSide);
    state.isThinking = false;
    if (!mv) {
      endGame(state.humanSide, "\u5bf9\u624b\u65e0\u5b50\u53ef\u8d70");
      return;
    }
    commitMove(mv, state.aiSide);
  }, 140);
}

function onCanvasClick(e) {
  unlockAudio();
  if (state.replayMode || state.gameOver || state.isThinking || state.turn !== state.humanSide) return;
  const rect = canvas.getBoundingClientRect();
  const pos = toBoardPosition((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height));
  if (!pos) return;
  const [r, c] = pos;
  const piece = state.board[r][c];
  const move = state.legalTargets.find((m) => m.to[0] === r && m.to[1] === c);
  if (move) {
    commitMove(move, state.humanSide);
    maybeAiTurn();
    return;
  }
  if (piece && getSide(piece) === state.humanSide) {
    state.selected = [r, c];
    state.legalTargets = legalMoves(state.board, state.humanSide).filter((m) => m.from[0] === r && m.from[1] === c);
    drawBoard();
    return;
  }
  state.selected = null;
  state.legalTargets = [];
  drawBoard();
}

function newGame() {
  state = createInitialState();
  hideResult();
  refreshTimerOwnerLabels();
  startBackgroundMusic();
  setStatus(`${sideLabel(state.turn)}\u5148\u884c`);
  drawBoard();
  updateTimersUI();
  updateReviewPanel();
  startTimerLoop();
  maybeAiTurn();
}

function undo() {
  if (state.replayMode || state.isThinking || !state.moveHistory.length) return;
  const steps = state.turn === state.aiSide ? 1 : Math.min(2, state.moveHistory.length);
  let snap = null;
  for (let i = 0; i < steps; i += 1) snap = state.moveHistory.pop();
  if (snap) restoreSnapshot(snap);
}

function enterReplayMode() {
  if (state.isThinking) return;
  if (state.replayMode) return;
  if (!state.recordBoards.length) {
    setStatus("?????????");
    return;
  }
  state.replayMode = true;
  state.replayIndex = 0;
  state.liveBoardBeforeReplay = cloneBoard(state.board);
  state.selected = null;
  state.legalTargets = [];
  state.board = cloneBoard(state.recordBoards[0]);
  setStatus("???????");
  hideResult();
  updateReviewPanel();
  drawBoard();
}

function exitReplayMode() {
  if (!state.replayMode) return;
  state.replayMode = false;
  if (state.liveBoardBeforeReplay) {
    state.board = cloneBoard(state.liveBoardBeforeReplay);
  } else {
    state.board = cloneBoard(state.recordBoards[state.recordBoards.length - 1]);
  }
  state.liveBoardBeforeReplay = null;
  state.selected = null;
  state.legalTargets = [];
  setStatus(state.gameOver ? "????????????" : `${sideLabel(state.turn)}??`);
  updateReviewPanel();
  drawBoard();
}

function stepReplay(delta) {
  if (!state.replayMode) return;
  const next = Math.min(Math.max(0, state.replayIndex + delta), state.recordBoards.length - 1);
  if (next === state.replayIndex) return;
  state.replayIndex = next;
  state.board = cloneBoard(state.recordBoards[state.replayIndex]);
  updateReviewPanel();
  setStatus(`????? ${state.replayIndex + 1} ???`);
  drawBoard();
}

function unlockAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") audioCtx.resume().then(startBackgroundMusic);
  else startBackgroundMusic();
}

function playTone(frequency, duration, wave, volume, when = 0) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function startBackgroundMusic() {
  if (!audioCtx || bgmLoopTimer || state.gameOver) return;
  const pattern = [262, 330, 392, 330, 294, 349, 440, 349];
  let idx = 0;
  bgmLoopTimer = setInterval(() => {
    if (!audioCtx || state.gameOver) return;
    const freq = pattern[idx % pattern.length];
    playTone(freq, 0.32, "sine", 0.035, 0);
    playTone(freq / 2, 0.4, "triangle", 0.012, 0);
    idx += 1;
  }, 420);
}

function stopBackgroundMusic() {
  if (bgmLoopTimer) {
    clearInterval(bgmLoopTimer);
    bgmLoopTimer = null;
  }
}

function playSound(type) {
  if (!audioCtx) return;
  if (type === "move") {
    playTone(420, 0.08, "triangle", 0.14, 0);
    return;
  }
  if (type === "capture") {
    playTone(320, 0.12, "sawtooth", 0.22, 0);
    playTone(220, 0.14, "sawtooth", 0.2, 0.08);
    return;
  }
  if (type === "check") {
    playTone(760, 0.08, "square", 0.24, 0);
    playTone(620, 0.08, "square", 0.2, 0.09);
    playTone(760, 0.08, "square", 0.24, 0.18);
    return;
  }
  if (type === "win") {
    playTone(520, 0.16, "triangle", 0.22, 0);
    playTone(660, 0.16, "triangle", 0.22, 0.13);
    playTone(780, 0.2, "triangle", 0.24, 0.26);
    playTone(1040, 0.28, "triangle", 0.26, 0.42);
    return;
  }
  if (type === "timeout") {
    playTone(180, 0.22, "sine", 0.24, 0);
    playTone(140, 0.24, "sine", 0.26, 0.18);
  }
}

canvas.addEventListener("click", onCanvasClick);
newGameBtn.addEventListener("click", () => {
  unlockAudio();
  newGame();
});
timePresetEl.addEventListener("change", newGame);
playerSideEl.addEventListener("change", newGame);
difficultyEl.addEventListener("change", () => setStatus(`AI \u96be\u5ea6\u5207\u6362\u4e3a ${difficultyEl.value} \u6863`));
undoBtn.addEventListener("click", undo);
reviewBtn.addEventListener("click", () => {
  unlockAudio();
  if (state.replayMode) exitReplayMode();
  else enterReplayMode();
});
reviewPrevBtn.addEventListener("click", () => stepReplay(-1));
reviewNextBtn.addEventListener("click", () => stepReplay(1));
reviewExitBtn.addEventListener("click", exitReplayMode);
resultRestartBtn.addEventListener("click", newGame);
resultModal.addEventListener("click", (e) => {
  if (e.target === resultModal) hideResult();
});

drawBoard();
updateTimersUI();
startTimerLoop();
newGame();
