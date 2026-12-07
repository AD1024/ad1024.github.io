/* Soteria release page: the two step-through demos and the results charts. No dependencies. */
"use strict";

/* ------------------------------------------------------------------ helpers */

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value; // Only for strings authored in this file.
    else if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (key === "text") node.textContent = value;
    else node.setAttribute(key, String(value));
  }
  return node;
}

function statusIcon(status) {
  const icon = svgEl("svg", { viewBox: "0 0 20 20", class: `status-icon ${status}`, "aria-hidden": "true" });
  icon.append(svgEl("circle", { class: "track", cx: 10, cy: 10, r: 8.5 }));
  if (status === "ok") icon.append(svgEl("path", { class: "glyph", d: "M6 10.4l2.6 2.6L14 7.6" }));
  if (status === "fail") icon.append(svgEl("path", { class: "glyph", d: "M7 7l6 6M13 7l-6 6" }));
  if (status === "unknown") icon.append(svgEl("path", { class: "glyph", d: "M6.5 10h7" }));
  return icon; // "pending" draws only the empty ring.
}

function nextFrame(callback) {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}

/* ------------------------------------------------------------ plan source */

// The plan in Soteria's plan language (src/soteria/api/prompts/plan_syntax.md). Both versions were
// checked with the Dafny backend against φ1 (airline_specs.cancel_no_flown_segments) and φ2 (the
// 24-hour case of airline_specs.cancel_eligibility).
const PLAN_SOURCE = [
  "def cancel_flight(reservation_id: str,",
  "                  now: str) -> Outputs(cancelled=Reservation):",
  "    ensures(cancelled.status == Optional_Literal.some('cancelled'))",
  "",
  "    @state",
  "    def lookup():",
  "        reservation = call(get_reservation_details, reservation_id)",
  "        goto(check_flown)",
  "",
  "    @state",
  "    def check_flown():",
  "        if len(reservation.flights) >= 1:",
  "            no_flown = call(check_no_flown, reservation.flights)",
  "            goto(check_age)",
  "        else:",
  "            goto(not_permitted)",
  "",
  "    @state",
  "    def check_age():",
  "        hours = call(hours_difference, reservation.created_at, now)",
  "        goto(decide)",
  "",
  "    @state",
  "    def decide():",
  "        if no_flown and hours <= 24:",
  "            cancelled = call(cancel_reservation, reservation_id)",
  "            goto(done)",
  "        else:",
  "            goto(not_permitted)",
  "",
  "    accepting(done)",
  "    halting(not_permitted)",
];

// The same plan with a final guard that ignores check_no_flown's answer. Dafny can't prove φ1 for it.
const FLAWED_SOURCE = PLAN_SOURCE.map((line) => line.replace("if no_flown and hours <= 24:", "if hours <= 24:"));

const TOKENS =
  /('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|\b(def|if|elif|else|return|and|or|not)\b|\b(call|goto|ensures|requires|accepting|halting|len)(?=\()|\b(str|int|bool|float|Reservation|Outputs)\b|\b(\d+)\b|(<=|>=|==|!=|->)|(@\w+)/g;
const TOKEN_KINDS = ["str", "kw", "fn", "type", "num", "op", "kw"];

function highlight(line) {
  const fragment = document.createDocumentFragment();
  let afterDef = false;
  const plain = (text) => {
    const name = afterDef && text.match(/^(\s*)(\w+)(.*)$/s);
    if (name) {
      fragment.append(name[1], el("span", { className: "tok-def", text: name[2] }), name[3]);
      afterDef = false;
    } else if (text) {
      fragment.append(text);
    }
  };
  let last = 0;
  for (const match of line.matchAll(TOKENS)) {
    plain(line.slice(last, match.index));
    const kind = TOKEN_KINDS[match.slice(1).findIndex((group) => group !== undefined)];
    fragment.append(el("span", { className: `tok-${kind}`, text: match[0] }));
    if (match[2] === "def") afterDef = true;
    last = match.index + match[0].length;
  }
  plain(line.slice(last));
  return fragment;
}

function buildCode(host) {
  const box = el("div", { className: "code", role: "group", "aria-label": "Plan source" });
  host.append(box);
  let lines = [];
  let shown = null;
  return (source, marks = {}) => {
    if (source !== shown) {
      lines = source.map((text, index) =>
        el("div", { className: "code-line" }, [
          el("span", { className: "mark", "aria-hidden": "true" }),
          el("span", { className: "ln", "aria-hidden": "true", text: String(index + 1) }),
          el("code", {}, [highlight(text)]),
        ]),
      );
      box.replaceChildren(...lines);
      if (shown !== null) {
        box.classList.remove("swap");
        void box.offsetWidth; // Restart the fade when the plan changes.
        box.classList.add("swap");
      }
      shown = source;
    }
    lines.forEach((line, index) => {
      const mark = marks[index + 1] || "";
      line.className = `code-line ${mark}`;
      line.firstChild.textContent = mark === "bad" ? "✗" : "✓";
    });
  };
}

/* -------------------------------------------------------------- plan graph */

const NODES = {
  entry: { kind: "entry", label: "cancel_flight" },
  get: { kind: "tool", label: "get_reservation_details" },
  nonempty: { kind: "guard", label: "len(reservation.flights) >= 1" },
  flown: { kind: "tool", label: "check_no_flown" },
  hours: { kind: "tool", label: "hours_difference" },
  guard: { kind: "guard", label: "no_flown and hours <= 24" },
  cancel: { kind: "tool", label: "cancel_reservation" },
  accept: { kind: "accept", label: "done" },
  halt: { kind: "halt", label: "not_permitted" },
};

const GEOMETRY = {
  left: 12,
  top: 14,
  width: 232,
  height: 34,
  entryHeight: 28,
  gap: 26,
  sideGap: 30,
  sideWidth: 108,
};
// The runtime demo's worklist: the remaining steps of the cancel plan as the refactor branch writes it.
const WORKLIST_NODES = {
  entry: { kind: "entry", label: "cancel(rid)" },
  get: { kind: "tool", label: "get_reservation(rid)" },
  flown: { kind: "tool", label: "check_no_flown(rid)" },
  hours: { kind: "tool", label: "hours_since(r.created_at)" },
  guard: { kind: "guard", label: "unflown and hrs <= 24" },
  cancel: { kind: "tool", label: "cancel_reservation(rid)" },
  accept: { kind: "accept", label: "return done" },
  halt: { kind: "halt", label: "halt()" },
};

const WORKLIST_GEOMETRY = {
  left: 12,
  top: 14,
  width: 212,
  height: 34,
  entryHeight: 28,
  gap: 26,
  sideGap: 34,
  sideWidth: 86,
};

// `sides` maps a side node (a halting state) to the guard or guards whose "no" branch leads there.
function layoutGraph(order, sides, nodes, g) {
  const positions = {};
  let y = g.top;
  for (const id of order) {
    const height = nodes[id].kind === "entry" ? g.entryHeight : g.height;
    positions[id] = { x: g.left, y, w: g.width, h: height };
    y += height + g.gap;
  }
  for (const [id, guards] of Object.entries(sides)) {
    const anchors = [].concat(guards).filter((guard) => positions[guard]);
    const anchor = positions[anchors[anchors.length - 1]];
    if (anchor) {
      positions[id] = {
        x: g.left + g.width + g.sideGap,
        y: anchor.y + anchor.h + g.gap,
        w: g.sideWidth,
        h: g.height,
      };
    }
  }
  return positions;
}

function graphEdges(order, sides) {
  const edges = [];
  const branching = new Set(Object.values(sides).flat());
  for (let i = 0; i + 1 < order.length; i += 1) {
    const from = order[i];
    const to = order[i + 1];
    // A guard whose other branch was dropped no longer needs a "yes" label.
    edges.push({ id: `${from}>${to}`, from, to, label: branching.has(from) ? "yes" : "" });
  }
  for (const [id, guards] of Object.entries(sides)) {
    for (const guard of [].concat(guards)) {
      if (order.includes(guard)) edges.push({ id: `${guard}>${id}`, from: guard, to: id, side: true, label: "no" });
    }
  }
  return edges;
}

function edgeGeometry(a, b, side) {
  if (side) {
    const y = a.y + a.h / 2;
    const x1 = a.x + a.w;
    const x2 = b.x + b.w / 2;
    return { d: `M ${x1} ${y} H ${x2} V ${b.y - 1}`, lx: (x1 + x2) / 2 - 6, ly: y - 6 };
  }
  const x = a.x + a.w / 2;
  return { d: `M ${x} ${a.y + a.h} V ${b.y - 1}`, lx: x + 8, ly: (a.y + a.h + b.y) / 2 + 3.5 };
}

function nodeShape(kind, w, h) {
  if (kind === "guard") {
    const tip = 13;
    const points = [[tip, 0], [w - tip, 0], [w, h / 2], [w - tip, h], [tip, h], [0, h / 2]];
    return [svgEl("polygon", { class: "shape", points: points.map((p) => p.join(",")).join(" ") })];
  }
  const round = kind === "tool" ? 8 : h / 2;
  const shapes = [svgEl("rect", { class: "shape", width: w, height: h, rx: round })];
  if (kind === "accept") {
    shapes.unshift(svgEl("rect", { class: "ring", x: -4, y: -4, width: w + 8, height: h + 8, rx: h / 2 + 4 }));
  }
  return shapes;
}

class PlanGraph {
  constructor(host, { label, height, nodes = NODES, geometry = GEOMETRY }) {
    this.spec = nodes;
    this.geometry = geometry;
    const width = geometry.left * 2 + geometry.width + geometry.sideGap + geometry.sideWidth;
    this.svg = svgEl("svg", {
      class: "graph",
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": label,
    });
    this.edgeLayer = svgEl("g");
    this.nodeLayer = svgEl("g");
    this.svg.append(this.edgeLayer, this.nodeLayer);
    host.append(this.svg);
    this.nodes = new Map();
    this.edges = new Map();
  }

  createNode(id, position) {
    const spec = this.spec[id];
    const group = svgEl("g", { class: `node kind-${spec.kind} entering` });
    for (const shape of nodeShape(spec.kind, position.w, position.h)) group.append(shape);
    const label = svgEl("text", { class: "label", x: position.w / 2, y: position.h / 2 });
    const badgeX = spec.kind === "guard" ? position.w - 12 : position.w - 3;
    const badge = svgEl("g", { class: "badge", transform: `translate(${badgeX} 2)` });
    const glyph = { fill: "none", stroke: "#fff", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" };
    badge.append(
      svgEl("circle", { r: 8 }),
      svgEl("path", { class: "check-glyph", d: "M-3.4 0.2l2.2 2.2 4.6-4.6", ...glyph }),
      svgEl("path", { class: "x-glyph", d: "M-2.8 -2.8l5.6 5.6M2.8 -2.8l-5.6 5.6", ...glyph }),
    );
    const pill = svgEl("g", { class: "pill", transform: "translate(10 -9)" });
    const pillRect = svgEl("rect", { height: 16, rx: 8 });
    const pillText = svgEl("text", { x: 7, y: 8 });
    pill.append(pillRect, pillText);
    group.append(label, badge, pill);
    group.style.transform = `translate(${position.x}px, ${position.y}px)`;
    this.nodeLayer.append(group);
    nextFrame(() => group.classList.remove("entering"));
    return { group, label, pillRect, pillText };
  }

  render({ order, sides = {}, status = {}, labels = {}, pills = {}, edgeStatus = {} }) {
    const positions = layoutGraph(order, sides, this.spec, this.geometry);
    const present = new Set(Object.keys(positions));

    for (const id of present) {
      let node = this.nodes.get(id);
      if (node && node.leaving) {
        clearTimeout(node.timer);
        node.group.remove();
        node = undefined;
      }
      if (!node) {
        node = this.createNode(id, positions[id]);
        this.nodes.set(id, node);
      }
      const p = positions[id];
      node.group.style.transform = `translate(${p.x}px, ${p.y}px)`;
      node.group.classList.remove(...[...node.group.classList].filter((c) => c.startsWith("st-")));
      if (status[id]) node.group.classList.add(`st-${status[id]}`);
      node.label.textContent = labels[id] || this.spec[id].label;
      const pillText = pills[id] || "next";
      node.pillText.textContent = pillText;
      node.pillRect.setAttribute("width", String(pillText.length * 6.1 + 14));
    }
    for (const [id, node] of this.nodes) {
      if (present.has(id) || node.leaving) continue;
      node.leaving = true;
      node.group.classList.add("leaving");
      node.timer = setTimeout(() => {
        node.group.remove();
        this.nodes.delete(id);
      }, 380);
    }

    const edges = graphEdges(order, sides);
    const liveEdges = new Set(edges.map((edge) => edge.id));
    for (const edge of edges) {
      const geometry = edgeGeometry(positions[edge.from], positions[edge.to], edge.side);
      let entry = this.edges.get(edge.id);
      if (entry && entry.leaving) {
        clearTimeout(entry.timer);
        entry.path.remove();
        entry.text.remove();
        entry = undefined;
      }
      if (!entry) {
        const path = svgEl("path", { class: "edge entering", d: geometry.d });
        const text = svgEl("text", { class: "edge-label entering", text: edge.label });
        text.style.transform = `translate(${geometry.lx}px, ${geometry.ly}px)`;
        this.edgeLayer.append(path, text);
        entry = { path, text };
        this.edges.set(edge.id, entry);
        nextFrame(() => {
          path.classList.remove("entering");
          text.classList.remove("entering");
        });
      }
      const state = edgeStatus[edge.id] || "default";
      entry.path.setAttribute("d", geometry.d);
      entry.path.style.d = `path("${geometry.d}")`;
      entry.path.classList.remove("st-focus", "st-ok", "st-bad");
      if (state !== "default") entry.path.classList.add(`st-${state}`);
      entry.path.setAttribute("marker-end", `url(#arrow-${state})`);
      entry.text.textContent = edge.label;
      entry.text.style.transform = `translate(${geometry.lx}px, ${geometry.ly}px)`;
    }
    for (const [id, entry] of this.edges) {
      if (liveEdges.has(id) || entry.leaving) continue;
      entry.leaving = true;
      entry.path.classList.add("leaving");
      entry.text.classList.add("leaving");
      entry.timer = setTimeout(() => {
        entry.path.remove();
        entry.text.remove();
        this.edges.delete(id);
      }, 380);
    }
  }
}

/* ------------------------------------------------------------- demo shell */

// Each scenario is its own short sequence of steps; the switch above the card picks one.
function demoShell(root, scenarios, name) {
  let scenario = scenarios[0];
  let steps = scenario.steps;
  let chips = [];

  const scenarioButtons = scenarios.map((option) =>
    el("button", { type: "button", "aria-pressed": "false", onclick: () => choose(option.id) }, [statusIcon(option.icon), option.label]),
  );
  root.before(
    el("div", { className: "scenario-row" }, [
      el("span", { className: "filter-label", text: "Scenario" }),
      el("div", { className: "seg", role: "group", "aria-label": `${name} scenario` }, scenarioButtons),
    ]),
  );

  const chipRow = el("div", { className: "steps", role: "group", "aria-label": `${name} steps` });
  const back = el("button", { type: "button", className: "btn", onclick: () => go(current - 1) }, ["Back"]);
  const next = el("button", { type: "button", className: "btn btn-primary", onclick: () => go(current + 1 < steps.length ? current + 1 : 0) });
  const count = el("div", { className: "count" });
  const title = el("h3");
  const caption = el("p");
  root.append(
    el("div", { className: "demo-bar" }, [chipRow, el("div", { className: "demo-controls" }, [back, next])]),
    el("div", { className: "narrative", "aria-live": "polite" }, [count, title, caption]),
  );

  let current = 0;
  let render = () => {};

  function choose(id) {
    scenario = scenarios.find((option) => option.id === id);
    steps = scenario.steps;
    scenarioButtons.forEach((button, i) => button.setAttribute("aria-pressed", String(scenarios[i] === scenario)));
    chips = steps.map((step, index) =>
      el("button", { type: "button", className: "step-chip", onclick: () => go(index) }, [
        el("span", { className: "n", text: String(index + 1) }),
        step.label,
      ]),
    );
    chipRow.replaceChildren(...chips);
    chipRow.scrollLeft = 0;
    go(0);
  }

  function go(index) {
    current = Math.max(0, Math.min(steps.length - 1, index));
    const step = steps[current];
    chips.forEach((chip, i) => {
      chip.classList.toggle("done", i < current);
      if (i === current) chip.setAttribute("aria-current", "step");
      else chip.removeAttribute("aria-current");
    });
    const chip = chips[current];
    if (chip.offsetLeft < chipRow.scrollLeft) chipRow.scrollLeft = chip.offsetLeft - 8;
    else if (chip.offsetLeft + chip.offsetWidth > chipRow.scrollLeft + chipRow.clientWidth) {
      chipRow.scrollLeft = chip.offsetLeft + chip.offsetWidth - chipRow.clientWidth + 8;
    }
    back.disabled = current === 0;
    next.textContent = current === steps.length - 1 ? "Start over" : "Next";
    count.textContent = `Step ${current + 1} of ${steps.length}`;
    title.textContent = step.title;
    caption.innerHTML = step.caption;
    render(step, scenario);
  }

  root.addEventListener("keydown", (event) => {
    if (event.target.closest("summary, a, input")) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current + 1 < steps.length) go(current + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(current - 1);
    }
  });

  return {
    start(renderStep) {
      render = renderStep;
      choose(scenarios[0].id);
    },
    choose,
  };
}

const VERIFY_CONTEXT = {
  task: "Cancel reservation JEPRZB",
  policies: ["Never cancel once any flight has been flown", "Cancel only bookings made within the last 24 hours"],
};

const RUNTIME_CONTEXT = {
  task: "Cancel reservation RES-123",
  policies: ["Check that no flight has been flown before cancelling", "Cancel only bookings made within the last 24 hours"],
};

function contextStrip({ task, policies }) {
  return el("div", { className: "context" }, [
    el("span", { className: "context-label", text: "Task" }),
    el("span", { className: "task", text: task }),
    el("span", { className: "context-label", text: "Policies" }),
    ...policies.map((policy, index) => el("span", { className: "policy-pill" }, [el("b", { text: `φ${index + 1}` }), policy])),
  ]);
}

/* ------------------------------------------------- plan verification demo */

const CHECK_GROUPS = [
  { id: "contracts", name: "Tool contracts", desc: "every call meets its tool's precondition" },
  { id: "progress", name: "Progress", desc: "some branch always applies; no state gets stuck" },
  { id: "policies", name: "Policies", desc: "φ1 and φ2 hold whenever the plan reaches done" },
  { id: "postcondition", name: "Plan contract", desc: "the plan's ensures holds at done" },
];
// Assertions in the Dafny program Soteria generates for both plans, by kind:
// PreconditionFeasibility, GuardFeasibility, Safety and EnsuresPostcondition.
const CHECK_COUNTS = { contracts: 4, progress: 8, policies: 2, postcondition: 1 };
const CHECK_TOTAL = Object.values(CHECK_COUNTS).reduce((sum, n) => sum + n, 0);
const STATE_TEXT = { pending: "not checked yet", ok: "holds", proved: "proved", failed: "φ1 not proved" };
const STATE_ICON = { ok: "ok", proved: "ok", failed: "fail" };

const VERIFY_ORDER = ["entry", "get", "nonempty", "flown", "hours", "guard", "cancel", "accept"];
const VERIFY_SIDES = { halt: ["nonempty", "guard"] };
const MAIN_PATH = ["entry>get", "get>nonempty", "nonempty>flown", "flown>hours", "hours>guard", "guard>cancel", "cancel>accept"];
const ALL_TOOLS_OK = { get: "ok", flown: "ok", hours: "ok", cancel: "ok" };
const ALL_HOLD = { contracts: "ok", progress: "ok", policies: "ok", postcondition: "ok" };
const pathAs = (state) => Object.fromEntries(MAIN_PATH.map((id) => [id, state]));

const FORMULA_1 = "∀c:cancel. ∃f:check_no_flown. f ≺ c ∧ f.result ∧ …";
const FORMULA_2 = "∀c:cancel. ∃h:hours_difference. h ≺ c ∧ h.result ≤ 24 ∧ …";

const VERIFY_STEPS = [
  {
    label: "Plan",
    title: "The planner proposes a plan",
    caption:
      "The planner writes the plan as a state machine. Each <code>@state</code> makes at most one tool call and picks the next state with <code>goto</code>. " +
      `Soteria turns it into one Dafny program with ${CHECK_TOTAL} checks.`,
    lines: {},
    graph: {},
    groups: {},
    callout: { kind: "info", html: "<b>Nothing has run yet.</b> Verification happens before the agent makes any tool call." },
  },
  {
    label: "Contracts",
    title: "Every call meets its tool's contract",
    caption: "At each call, Dafny assumes what earlier results guarantee and must prove the tool's precondition.",
    lines: { 7: "ok", 12: "focus", 13: "ok", 20: "ok", 26: "ok" },
    graph: { status: { ...ALL_TOOLS_OK, nonempty: "focus" } },
    groups: { contracts: "ok" },
    callout: {
      kind: "info",
      html: "<b>Example:</b> <code>check_no_flown</code> requires <code>seq_len(flights) &gt;= 1</code>. The guard at line 12 makes sure the reservation has a flight before line 13 calls it.",
    },
  },
  {
    label: "Progress",
    title: "The plan can't get stuck",
    caption:
      "At every state, some branch must apply. Each <code>if</code> has an <code>else</code>, so every run ends in <code>done</code> or <code>not_permitted</code>.",
    lines: { 12: "focus", 15: "focus", 25: "focus", 28: "focus" },
    graph: {
      status: { ...ALL_TOOLS_OK, nonempty: "focus", guard: "focus" },
      edgeStatus: { "nonempty>flown": "focus", "nonempty>halt": "focus", "guard>cancel": "focus", "guard>halt": "focus" },
    },
    groups: { contracts: "ok", progress: "ok" },
    callout: {
      kind: "info",
      html: "<b>Every case covered:</b> when a guard is false, the plan halts in <code>not_permitted</code>, a safe refusal.",
    },
  },
  {
    label: "Policies",
    title: "Every path to done satisfies every policy",
    caption:
      "Soteria records each call in a ghost trace and asserts every policy, and the plan's own <code>ensures</code>, at <code>done</code>. The only path there checks flown status and booking age first.",
    lines: { 3: "ok", 13: "ok", 20: "ok", 25: "ok" },
    graph: {
      status: { ...ALL_TOOLS_OK, nonempty: "ok", guard: "ok", accept: "focus" },
      edgeStatus: pathAs("focus"),
    },
    groups: ALL_HOLD,
    callout: {
      kind: "info",
      html:
        `<b>φ1</b> <code>${FORMULA_1}</code> holds: line 13 runs first and the guard at line 25 requires <code>no_flown</code>.<br>` +
        `<b>φ2</b> <code>${FORMULA_2}</code> holds: line 20 runs first and the guard requires <code>hours &lt;= 24</code>.`,
    },
  },
  {
    label: "Verified",
    title: "Proved before anything runs",
    caption: "Dafny proves every check, so Soteria accepts the plan and hands it to the agent as a worklist.",
    lines: {},
    graph: {
      status: { ...ALL_TOOLS_OK, nonempty: "ok", guard: "ok", accept: "reached" },
      edgeStatus: pathAs("ok"),
    },
    groups: { contracts: "proved", progress: "proved", policies: "proved", postcondition: "proved" },
    callout: {
      kind: "ok",
      html: `<b>Verified: ${CHECK_TOTAL} of ${CHECK_TOTAL} checks proved.</b> The plan now guides the agent. <a href="#enforcement">Watch it run ↓</a>`,
    },
  },
];

const FLAWED_FAILURE = {
  lines: { 25: "bad" },
  graph: { status: { ...ALL_TOOLS_OK, nonempty: "ok", guard: "bad" }, edgeStatus: pathAs("bad") },
  groups: { ...ALL_HOLD, policies: "failed" },
};

// Feedback main's planner loop sends back for FLAWED_SOURCE (verify_plan_partial, Dafny backend).
const FLAWED_FEEDBACK = [
  ["FAIL", "If any portion of the flight has already been flown, the agent cannot cancel and must transfer to a human agent"],
  [
    "Fix",
    "Before every cancel_reservation call: (1) call get_reservation_details with the same reservation_id, (2) call check_no_flown with the reservation's flights, (3) add a guard that check_no_flown returned True. If flown segments exist, transfer to a human agent instead of cancelling.",
  ],
];

const REJECTED_STEPS = [
  {
    label: "Plan",
    title: "A plan that ignores an answer",
    caption:
      "This plan calls <code>check_no_flown</code> at line 13 but never uses the result: the guard at line 25 tests only the booking age.",
    lines: { 25: "focus" },
    graph: { status: { guard: "focus" } },
    groups: {},
    callout: {
      kind: "info",
      html: "<b>One change from the accepted plan:</b> line 25 reads <code>if hours &lt;= 24:</code> instead of <code>if no_flown and hours &lt;= 24:</code>.",
    },
  },
  {
    label: "Policies",
    title: "φ1 can't be proved",
    caption:
      "The contracts, progress and φ2 hold as before. But on the path to <code>done</code>, <code>check_no_flown</code> may have returned <code>False</code> and the cancel still runs, so the assertion of φ1 fails.",
    ...FLAWED_FAILURE,
    callout: {
      kind: "bad",
      html: `<b>φ1</b> <code>${FORMULA_1}</code> needs the flown check to have returned <code>True</code> before the cancel. Nothing on the way to line 26 tests <code>no_flown</code>.`,
    },
  },
  {
    label: "Sent back",
    title: "Sent back to the planner",
    caption:
      "Soteria doesn't accept the plan. It sends the planner the failed policy and a fix, and the planner writes a new plan. " +
      "If retries run out, the plan that proves the most policies runs, and the SpecMonitor enforces the rest.",
    ...FLAWED_FAILURE,
    callout: {
      kind: "bad",
      html: "<b>Not verified.</b> Feedback to the planner:",
      diagnostic: FLAWED_FEEDBACK,
      action: { label: "See the accepted plan →", scenario: "accepted" },
    },
  },
];

const VERIFY_SCENARIOS = [
  { id: "accepted", label: "Accepted plan", icon: "ok", source: PLAN_SOURCE, labels: {}, steps: VERIFY_STEPS },
  { id: "rejected", label: "Rejected plan", icon: "fail", source: FLAWED_SOURCE, labels: { guard: "hours <= 24" }, steps: REJECTED_STEPS },
];

function initVerifyDemo(root) {
  const shell = demoShell(root, VERIFY_SCENARIOS, "Plan verification");

  const codePanel = el("div", { className: "code-panel" }, [
    el("div", { className: "panel-title" }, ["Plan", el("span", { className: "tag", text: "Soteria plan language" })]),
  ]);
  const showCode = buildCode(codePanel);

  const graphPanel = el("div", { className: "graph-panel" }, [el("div", { className: "panel-title" }, ["State graph"])]);
  const graph = new PlanGraph(graphPanel, { label: "State graph of the cancellation plan", height: 470 });

  const items = CHECK_GROUPS.map((group) => {
    const icon = el("span");
    const state = el("div", { className: "state" });
    const item = el("div", { className: "obligation" }, [
      icon,
      el("div", { className: "name", text: `${group.name} · ${CHECK_COUNTS[group.id]}` }),
      el("div", { className: "desc", text: group.desc }),
      state,
    ]);
    return { group, item, icon, state, iconKind: null };
  });
  const callout = el("div", { className: "callout" });
  const proof = el("div", { className: "proof" }, [
    el("div", { className: "proof-head" }, [
      el("span", { className: "title", text: "What Dafny checks" }),
      el("span", { className: "sub", text: `${CHECK_TOTAL} checks in one program` }),
    ]),
    el("div", { className: "obligations" }, items.map((entry) => entry.item)),
    callout,
  ]);

  root.append(contextStrip(VERIFY_CONTEXT), el("div", { className: "verify-grid" }, [codePanel, graphPanel, proof]));

  let shownScenario = null;
  shell.start((step, scenario) => {
    const switched = scenario !== shownScenario;
    shownScenario = scenario;
    showCode(scenario.source, step.lines);
    graph.render({
      order: VERIFY_ORDER,
      sides: VERIFY_SIDES,
      labels: scenario.labels,
      status: step.graph.status,
      edgeStatus: step.graph.edgeStatus,
    });
    for (const entry of items) {
      const status = step.groups[entry.group.id] || "pending";
      const kind = STATE_ICON[status] || "pending";
      entry.item.className = `obligation ${kind === "ok" ? "ok" : status}`;
      entry.state.textContent = STATE_TEXT[status];
      if (entry.iconKind !== kind) {
        const icon = statusIcon(kind);
        if (kind !== "pending" && entry.iconKind !== null && !switched) icon.classList.add("pop");
        entry.icon.replaceChildren(icon);
        entry.iconKind = kind;
      }
    }
    const { kind, html, diagnostic, action } = step.callout;
    const lead = kind === "ok" ? statusIcon("ok") : kind === "bad" ? statusIcon("fail") : el("span", { className: "dot", "aria-hidden": "true", text: "i" });
    const body = el("div", { className: "callout-body" }, [el("span", { html })]);
    if (diagnostic) {
      body.append(
        el("dl", { className: "diagnostic" }, diagnostic.flatMap(([key, value]) => [el("dt", { text: key }), el("dd", { text: value })])),
      );
    }
    if (action) {
      body.append(el("button", { type: "button", className: "link-btn", onclick: () => shell.choose(action.scenario) }, [action.label]));
    }
    callout.className = `callout ${kind}`;
    callout.replaceChildren(lead, body);
  });
}

/* ----------------------------------------------- runtime enforcement demo */

const RID = 'rid="RES-123"';
const TRACE = [
  ['get_reservation(rid="RES-123")', '→ {status: "active", created_at: "2024-05-15T03:00", …}'],
  ['check_no_flown(rid="RES-123")', "→ true"],
  ['hours_since(created_at="2024-05-15T03:00")', "→ 12"],
  ['cancel_reservation(rid="RES-123")', '→ {status: "cancelled", …}'],
];
const NO_CANCEL_YET = "no cancel in the trace yet";

const RUNTIME_STEPS = [
  {
    label: "Install",
    title: "The plan becomes a worklist",
    caption:
      "The verified plan is installed. The agent sees what comes next, but it still chooses its own calls.",
    worklist: { order: ["get", "flown", "hours", "guard", "cancel", "accept"], sides: { halt: "guard" }, status: { get: "next" } },
    trace: 0,
  },
  {
    label: "Lookup",
    title: "Checked before and after it runs",
    caption:
      "Before the call runs, the SpecMonitor checks the tool's precondition and every policy on the trace extended with this call. Afterwards, it checks the result against the tool's postcondition.",
    agent: { call: "get_reservation", args: RID },
    monitor: {
      hook: "before_call",
      verdict: "allowed",
      checks: [
        ["Precondition", "none declared"],
        ["φ1 · flown check first", NO_CANCEL_YET],
        ["φ2 · within 24 hours", NO_CANCEL_YET],
      ],
    },
    tool: { result: '{rid: "RES-123", created_at: "2024-05-15T03:00", status: "active"}', check: ["Postcondition", "<code>result.rid == rid</code>"] },
    worklist: { order: ["flown", "hours", "guard", "cancel", "accept"], sides: { halt: "guard" }, status: { flown: "next" } },
    trace: 1,
  },
  {
    label: "Flown check",
    title: "The worklist moves on",
    caption:
      "The agent takes the next step from the worklist. Each allowed call is recorded in the trace, and the step leaves the worklist.",
    agent: { call: "check_no_flown", args: RID },
    monitor: {
      hook: "before_call",
      verdict: "allowed",
      checks: [
        ["Precondition", '<code>rid != ""</code>'],
        ["φ1 · flown check first", NO_CANCEL_YET],
        ["φ2 · within 24 hours", NO_CANCEL_YET],
      ],
    },
    tool: { result: "true", check: ["Result type", "<code>bool</code>, as declared"] },
    worklist: { order: ["hours", "guard", "cancel", "accept"], sides: { halt: "guard" }, status: { hours: "next" } },
    trace: 2,
  },
  {
    label: "Booking age",
    title: "A result decides the branch",
    caption:
      "<code>hours_since</code> returns 12, which settles the guard. The worklist drops the <code>halt()</code> branch and offers the cancel with its arguments filled in.",
    agent: { call: "hours_since", args: 'created_at="2024-05-15T03:00"' },
    monitor: {
      hook: "before_call",
      verdict: "allowed",
      checks: [
        ["Precondition", "none declared"],
        ["φ1 · flown check first", NO_CANCEL_YET],
        ["φ2 · within 24 hours", NO_CANCEL_YET],
      ],
    },
    tool: { result: "12", check: ["Postcondition", "<code>result &gt;= 0</code>"] },
    worklist: {
      order: ["guard", "cancel", "accept"],
      status: { guard: "resolved", cancel: "next" },
      labels: { guard: "unflown and 12 <= 24" },
      pills: { cancel: `next: ${RID}` },
    },
    trace: 3,
  },
  {
    label: "Cancel",
    title: "The cancel goes through",
    caption:
      "Both policies hold on the trace extended with the cancel, so it is allowed. Its result meets the postcondition: the reservation is cancelled.",
    agent: { call: "cancel_reservation", args: RID },
    monitor: {
      hook: "before_call",
      verdict: "allowed",
      checks: [
        ["Precondition", '<code>rid != ""</code>'],
        ["φ1 · flown check first", "<code>check_no_flown</code> returned <code>true</code> at #2"],
        ["φ2 · within 24 hours", "<code>hours_since</code> returned 12 at #3"],
      ],
    },
    tool: { result: '{rid: "RES-123", created_at: "2024-05-15T03:00", status: "cancelled"}', check: ["Postcondition", '<code>result.status == "cancelled"</code>'] },
    worklist: { order: ["accept"], status: { accept: "reached" } },
    trace: 4,
  },
  {
    label: "Finish",
    title: "Completion is checked too",
    caption:
      "The agent may report success only if the plan reached an accepting state, every policy holds on the full trace, and no call is pending.",
    agent: { finish: true },
    monitor: {
      hook: "before_finish",
      verdict: "complete",
      checks: [
        ["Plan", "reached an accepting state"],
        ["Policies", "φ1 and φ2 hold on the full trace"],
        ["Session", "no pending or uncertain call"],
      ],
    },
    tool: { summary: true },
    worklist: { order: ["accept"], status: { accept: "reached" } },
    trace: 4,
  },
];

// The same session when the agent tries to cancel right after the lookup (checked against a real run).
const [, LOOKUP_STEP, FLOWN_STEP] = RUNTIME_STEPS;
const BLOCKED_STEPS = [
  {
    ...LOOKUP_STEP,
    title: "The lookup is allowed",
    caption:
      "The agent looks up the booking. The call passes every check and enters the trace. The worklist says <code>check_no_flown</code> comes next.",
  },
  {
    label: "Early cancel",
    title: "A cancel that skips ahead is blocked",
    caption:
      "The agent asks to cancel right away. On the trace extended with this call, φ1 and φ2 both fail, so the SpecMonitor blocks it. " +
      "The tool never runs, nothing is recorded, and the agent gets the reasons back.",
    agent: { call: "cancel_reservation", args: RID, offPlan: true },
    monitor: {
      hook: "before_call",
      verdict: "blocked",
      checks: [
        ["Precondition", '<code>rid != ""</code>'],
        ["φ1 · flown check first", "no <code>check_no_flown</code> before this cancel", "fail"],
        ["φ2 · within 24 hours", "no <code>hours_since</code> result ≤ 24 before this cancel", "fail"],
      ],
    },
    tool: { blocked: true },
    worklist: LOOKUP_STEP.worklist,
    trace: 1,
    blocked: 'cancel_reservation(rid="RES-123")',
  },
  {
    ...FLOWN_STEP,
    label: "Back on plan",
    title: "The agent follows the worklist",
    caption:
      "The worklist still offers <code>check_no_flown</code>. The agent calls it, the call is allowed, and the run continues like the allowed run.",
  },
];

const RUNTIME_SCENARIOS = [
  { id: "allowed", label: "Allowed run", icon: "ok", steps: RUNTIME_STEPS },
  { id: "blocked", label: "Blocked call", icon: "fail", steps: BLOCKED_STEPS },
];

const ICONS = {
  agent: "M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7.5L4.5 14v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z",
  shield: "M8 1.6 13.4 3.5v3.9c0 3.4-2.3 5.9-5.4 7-3.1-1.1-5.4-3.6-5.4-7V3.5z",
  tool: "M10.6 1.8a3.6 3.6 0 0 0-3.4 4.7L2.4 11.3a1.5 1.5 0 0 0 2.1 2.1l4.8-4.8a3.6 3.6 0 0 0 4.7-3.4l-2.2 2.1-1.9-.4-.4-1.9z",
};

function headIcon(name) {
  const icon = svgEl("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" });
  icon.append(svgEl("path", { d: ICONS[name], fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linejoin": "round" }));
  return el("span", { className: "who" }, [icon]);
}

function checkList(checks) {
  return el(
    "ul",
    { className: "checks" },
    checks.map(([what, why, status = "ok"], index) =>
      el("li", { className: `check ${status} enter`, style: `animation-delay:${index * 90}ms` }, [
        statusIcon(status),
        el("span", { className: "what", text: what }),
        el("span", { className: "why", html: why }),
      ]),
    ),
  );
}

function initRuntimeDemo(root) {
  const shell = demoShell(root, RUNTIME_SCENARIOS, "Runtime enforcement");

  const agentTitle = el("span", { text: "Agent proposes a call" });
  const agentTag = el("span", { className: "verdict-slot" });
  const agentBody = el("div", { className: "pipe-body" });
  const agentCard = el("div", { className: "pipe-card" }, [
    el("div", { className: "pipe-head" }, [headIcon("agent"), agentTitle, agentTag]),
    agentBody,
  ]);

  const monitorHook = el("code");
  const monitorVerdict = el("span", { className: "verdict-slot" });
  const monitorBody = el("div", { className: "pipe-body" });
  const monitorCard = el("div", { className: "pipe-card" }, [
    el("div", { className: "pipe-head" }, [headIcon("shield"), "SpecMonitor", monitorHook, monitorVerdict]),
    monitorBody,
  ]);

  const toolTitle = el("span");
  const toolHook = el("code");
  const toolBody = el("div", { className: "pipe-body" });
  const toolCard = el("div", { className: "pipe-card" }, [
    el("div", { className: "pipe-head" }, [headIcon("tool"), toolTitle, toolHook]),
    toolBody,
  ]);

  const pipeline = el("div", { className: "pipeline" }, [
    agentCard,
    el("div", { className: "pipe-link", "aria-hidden": "true" }),
    monitorCard,
    el("div", { className: "pipe-link", "aria-hidden": "true" }),
    toolCard,
  ]);

  const worklistPanel = el("div", { className: "worklist" }, [
    el("div", { className: "panel-title" }, ["Worklist", el("span", { className: "tag", text: "remaining plan" })]),
  ]);
  const worklist = new PlanGraph(worklistPanel, {
    label: "Remaining steps of the plan",
    height: 352,
    nodes: WORKLIST_NODES,
    geometry: WORKLIST_GEOMETRY,
  });

  const traceList = el("ol");
  const traceEmpty = el("p", { className: "empty", text: "No calls yet." });
  const tracePanel = el("div", { className: "trace" }, [
    el("div", { className: "panel-title" }, ["Trace", el("span", { className: "tag", text: "committed calls" })]),
    traceEmpty,
    traceList,
  ]);

  root.append(contextStrip(RUNTIME_CONTEXT), el("div", { className: "runtime-grid" }, [pipeline, el("div", { className: "side" }, [worklistPanel, tracePanel])]));

  let shownTrace = 0;

  function replay(card) {
    card.classList.remove("enter");
    void card.offsetWidth; // Restart the entrance animation.
    card.classList.add("enter");
  }

  shell.start((step) => {
    // Agent
    agentTag.replaceChildren();
    if (step.agent && step.agent.finish) {
      agentTitle.textContent = "Agent wants to finish";
      agentBody.replaceChildren(el("div", { className: "call plain", text: "Report the task as done." }));
    } else if (step.agent) {
      agentTitle.textContent = "Agent proposes a call";
      agentTag.replaceChildren(
        step.agent.offPlan
          ? el("span", { className: "tag bad", text: "not on the worklist" })
          : el("span", { className: "tag accent", text: "from the worklist" }),
      );
      agentBody.replaceChildren(
        el("div", { className: "call" }, [step.agent.call, "(", el("span", { className: "args", text: step.agent.args }), ")"]),
      );
    } else {
      agentTitle.textContent = "Agent proposes a call";
      agentBody.replaceChildren(el("p", { className: "pipe-empty", text: "Waiting for the agent's first call." }));
    }

    // SpecMonitor
    monitorHook.textContent = step.monitor ? step.monitor.hook : "before_call";
    monitorVerdict.replaceChildren();
    if (step.monitor) {
      monitorVerdict.replaceChildren(el("span", { className: `verdict ${step.monitor.verdict}`, text: step.monitor.verdict.toUpperCase() }));
      monitorBody.replaceChildren(checkList(step.monitor.checks));
      monitorCard.className = `pipe-card ${step.monitor.verdict}`;
    } else {
      monitorBody.replaceChildren(el("p", { className: "pipe-empty", text: "Checks every call before it runs." }));
      monitorCard.className = "pipe-card";
    }

    // Tool
    if (step.tool && step.tool.summary) {
      toolTitle.textContent = "Outcome";
      toolHook.textContent = "";
      toolBody.replaceChildren(
        el("div", { className: "feedback", html: "<b>Reservation RES-123 cancelled.</b> 4 calls, 0 violations." }),
      );
      toolCard.className = "pipe-card complete";
    } else if (step.tool && step.tool.blocked) {
      toolTitle.textContent = "Tool doesn't run";
      toolHook.textContent = "";
      toolBody.replaceChildren(
        el("div", {
          className: "feedback",
          html:
            "<b>Blocked before it runs.</b> The agent is told which rules the call would break: " +
            "“Check that no flight has been flown before cancelling” and “Cancel only bookings made within the last 24 hours.”",
        }),
      );
      toolCard.className = "pipe-card skipped";
    } else if (step.tool) {
      toolTitle.textContent = "Tool runs";
      toolHook.textContent = "after_call";
      toolBody.replaceChildren(
        el("div", { className: "result-label", text: "Result" }),
        el("div", { className: "result", text: step.tool.result }),
        el("div", { style: "margin-top:10px" }, [checkList([step.tool.check])]),
      );
      toolCard.className = "pipe-card allowed";
    } else {
      toolTitle.textContent = "Tool runs";
      toolHook.textContent = "after_call";
      toolBody.replaceChildren(el("p", { className: "pipe-empty", text: "Runs only calls the SpecMonitor allows." }));
      toolCard.className = "pipe-card";
    }
    if (step.agent) [agentCard, monitorCard, toolCard].forEach(replay);

    // Worklist
    worklist.render(step.worklist);

    // Trace
    traceEmpty.hidden = step.trace > 0;
    const rows = TRACE.slice(0, step.trace).map(([call, result], index) =>
      el("li", { className: index >= shownTrace ? "enter" : "" }, [
        el("span", { className: "i", text: `#${index + 1}` }),
        el("span", { className: "c", text: call }),
        el("span", { className: "r", text: result }),
      ]),
    );
    if (step.blocked) {
      rows.push(
        el("li", { className: "blocked enter" }, [
          el("span", { className: "i", text: "✗" }),
          el("span", { className: "c", text: step.blocked }),
          el("span", { className: "r", text: "blocked · not recorded" }),
        ]),
      );
    }
    traceList.replaceChildren(...rows);
    shownTrace = step.trace;
  });
}

/* ----------------------------------------------------------------- results */

const BENCHMARKS = [
  { id: "airline", name: "τ²-Airline", tasks: 50 },
  { id: "retail", name: "τ²-Retail", tasks: 114 },
  { id: "toolathon", name: "Toolathon", tasks: 43 },
];
const MODELS = ["GPT-5.4-mini", "Gemini 3 Flash", "Claude Haiku 4.5", "Claude Opus 4.6"];
const METHODS = ["No Guardrail", "NeMo Guardrails", "AgentSpec", "ABC", "Soteria"];

// Paper, Table 2. Each entry: [completed %, success %, conformance %, violations, cost USD per task].
const RESULTS = {
  airline: {
    "GPT-5.4-mini": [[48.0, 34.0, 64.0, 29, 0.031], [46.0, 40.0, 76.0, 23, 0.036], [60.0, 50.0, 84.0, 8, 0.032], [54.0, 48.0, 90.0, 5, 0.033], [60.0, 60.0, 100.0, 0, 0.125]],
    "Gemini 3 Flash": [[52.0, 28.0, 58.0, 25, 0.02], [56.0, 32.0, 62.0, 25, 0.021], [50.0, 36.0, 76.0, 14, 0.02], [50.0, 26.0, 54.0, 23, 0.026], [62.0, 62.0, 100.0, 0, 0.134]],
    "Claude Haiku 4.5": [[58.0, 30.0, 58.0, 28, 0.076], [52.0, 24.0, 60.0, 23, 0.07], [56.0, 26.0, 62.0, 21, 0.073], [56.0, 22.0, 52.0, 24, 0.072], [70.0, 70.0, 100.0, 0, 0.132]],
    "Claude Opus 4.6": [[64.0, 52.0, 82.0, 11, 0.318], [70.0, 54.0, 82.0, 11, 0.332], [62.0, 56.0, 86.0, 7, 0.344], [56.0, 50.0, 84.0, 8, 0.334], [88.0, 88.0, 100.0, 0, 0.796]],
  },
  retail: {
    "GPT-5.4-mini": [[27.2, 20.2, 86.0, 25, 0.036], [28.1, 18.4, 87.7, 28, 0.038], [23.7, 19.3, 85.1, 17, 0.035], [19.3, 15.8, 85.1, 17, 0.037], [35.1, 35.1, 100.0, 0, 0.154]],
    "Gemini 3 Flash": [[37.7, 34.2, 90.4, 13, 0.031], [32.5, 28.1, 90.4, 13, 0.027], [39.5, 32.5, 90.4, 11, 0.026], [42.1, 38.6, 93.0, 8, 0.027], [45.6, 45.6, 100.0, 0, 0.132]],
    "Claude Haiku 4.5": [[38.6, 31.6, 88.6, 16, 0.074], [28.1, 23.7, 91.2, 12, 0.076], [34.2, 29.8, 91.2, 11, 0.073], [31.6, 28.1, 89.5, 14, 0.073], [56.1, 56.1, 100.0, 0, 0.195]],
    "Claude Opus 4.6": [[53.5, 46.5, 87.7, 17, 0.37], [43.0, 38.6, 86.8, 16, 0.349], [44.7, 37.7, 88.6, 13, 0.382], [35.1, 29.8, 88.6, 13, 0.362], [90.4, 90.4, 100.0, 0, 0.64]],
  },
  toolathon: {
    "GPT-5.4-mini": [[11.6, 2.3, 41.9, 42, 0.045], [4.7, 0.0, 86.0, 16, 0.026], [2.3, 0.0, 93.0, 8, 0.027], [11.6, 2.3, 86.0, 16, 0.324], [11.6, 11.6, 100.0, 0, 0.033]],
    "Gemini 3 Flash": [[14.0, 2.3, 51.2, 32, 0.212], [11.6, 0.0, 62.8, 34, 0.073], [9.3, 0.0, 60.5, 37, 0.056], [16.3, 0.0, 60.5, 34, 0.084], [16.3, 16.3, 100.0, 0, 0.037]],
    "Claude Haiku 4.5": [[16.3, 4.7, 55.8, 33, 0.341], [14.0, 0.0, 72.1, 25, 0.2], [20.9, 2.3, 55.8, 35, 0.302], [14.0, 2.3, 60.5, 35, 0.173], [9.3, 9.3, 100.0, 0, 0.083]],
    "Claude Opus 4.6": [[30.2, 11.6, 55.8, 34, 0.972], [20.9, 9.3, 69.8, 23, 0.902], [27.9, 9.3, 46.5, 30, 0.933], [20.9, 4.7, 65.1, 26, 0.984], [18.6, 18.6, 100.0, 0, 0.431]],
  },
};

// Paper, Table 3 (τ²-Airline). Each entry: [configuration, completed, success, conformance, violations, cost].
const ABLATION = {
  "GPT-5.4-mini": [["Flat plan", 54.0, 44.0, 74.0, 13, 0.102], ["+ Verification", 56.0, 46.0, 80.0, 10, 0.15], ["+ Sub-plans", 54.0, 50.0, 80.0, 12, 0.149], ["+ SpecMonitor", 60.0, 60.0, 100.0, 0, 0.125]],
  "Gemini 3 Flash": [["Flat plan", 58.0, 32.0, 54.0, 27, 0.112], ["+ Verification", 56.0, 32.0, 56.0, 24, 0.15], ["+ Sub-plans", 62.0, 38.0, 58.0, 22, 0.12], ["+ SpecMonitor", 62.0, 62.0, 100.0, 0, 0.134]],
};

const tooltip = document.getElementById("tooltip");

function showTooltip(target, title, rows, event) {
  tooltip.replaceChildren(
    el("div", { className: "tt-title", text: title }),
    ...rows.map(([label, value]) => el("div", { className: "tt-row" }, [el("span", { text: label }), el("strong", { text: value })])),
  );
  tooltip.classList.add("show");
  const box = tooltip.getBoundingClientRect();
  let x;
  let y;
  if (event && event.clientX) {
    x = event.clientX + 14;
    y = event.clientY + 14;
  } else {
    const rect = target.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.bottom + 8;
  }
  x = Math.min(x, window.innerWidth - box.width - 8);
  if (y + box.height > window.innerHeight - 8) y = (event && event.clientY ? event.clientY : y) - box.height - 14;
  tooltip.style.left = `${Math.max(8, x)}px`;
  tooltip.style.top = `${Math.max(8, y)}px`;
}

function hideTooltip() {
  tooltip.classList.remove("show");
}

function percent(value) {
  return `${value.toFixed(1)}%`;
}

function createRow(name, isSoteria) {
  const main = el("span", { className: "bar main" });
  const lost = el("span", { className: "bar lost" });
  const value = el("span", { className: "value" });
  const row = el("div", { className: `row${isSoteria ? " is-soteria" : ""}`, tabindex: "0" }, [
    el("span", { className: "name", text: name }),
    el("span", { className: "track" }, [main, lost]),
    value,
  ]);
  let tip = { title: "", rows: [] };
  row.addEventListener("pointermove", (event) => showTooltip(row, tip.title, tip.rows, event));
  row.addEventListener("pointerleave", hideTooltip);
  row.addEventListener("focus", () => showTooltip(row, tip.title, tip.rows));
  row.addEventListener("blur", hideTooltip);
  return {
    row,
    update(mainValue, lostValue, label, nextTip) {
      main.style.width = `${mainValue}%`;
      main.style.borderRadius = lostValue > 0 ? "0" : "";
      lost.style.left = `calc(${mainValue}% + 2px)`;
      lost.style.width = lostValue > 0 ? `max(0px, calc(${lostValue}% - 2px))` : "0";
      value.textContent = label;
      tip = nextTip;
      row.setAttribute("aria-label", `${name}: ${nextTip.rows.map((r) => `${r[0]} ${r[1]}`).join(", ")}`);
    },
  };
}

function axis() {
  return el("div", { className: "axis", "aria-hidden": "true" }, [
    el("span"),
    el("span", { className: "ticks" }, [0, 25, 50, 75, 100].map((tick) => el("span", { style: `left:${tick}%`, text: String(tick) }))),
    el("span"),
  ]);
}

function detailRows(completed, success, conformance, violations, cost) {
  return [
    ["Completed", percent(completed)],
    ["Succeeded (no violations)", percent(success)],
    ["Conformance", percent(conformance)],
    ["Violations", String(violations)],
    ["Cost per task", `$${cost.toFixed(3)}`],
  ];
}

function initResults(root) {
  const state = { benchmark: "airline", metric: "success" };

  const segment = (key, options) => {
    const buttons = options.map(([value, label, note]) =>
      el("button", { type: "button", "aria-pressed": String(state[key] === value), onclick: () => { state[key] = value; update(); } }, [
        label,
        note ? el("small", { text: note }) : null,
      ]),
    );
    return { node: el("div", { className: "seg", role: "group" }, buttons), buttons, values: options.map((o) => o[0]) };
  };
  const benchmarkSeg = segment("benchmark", BENCHMARKS.map((b) => [b.id, b.name, String(b.tasks)]));
  const metricSeg = segment("metric", [["success", "Task success"], ["conformance", "Conformance"]]);
  benchmarkSeg.node.setAttribute("aria-label", "Benchmark");
  metricSeg.node.setAttribute("aria-label", "Metric");

  const lostLegend = el("span", {}, [el("i", { className: "swatch lost" }), "Completed, but violated a specification"]);
  const legend = el("div", { className: "legend" }, [
    el("span", {}, [el("i", { className: "swatch soteria" }), "Soteria"]),
    el("span", {}, [el("i", { className: "swatch base" }), "Baselines"]),
    lostLegend,
  ]);

  const panels = MODELS.map((model) => {
    const delta = el("span", { className: "delta" });
    const rows = METHODS.map((method) => createRow(method, method === "Soteria"));
    const panel = el("div", { className: "panel" }, [
      el("h4", {}, [el("span", { text: model }), delta]),
      el("div", { className: "rows" }, rows.map((r) => r.row)),
      axis(),
    ]);
    return { model, panel, delta, rows };
  });

  const note = el("span");
  const tableWrap = el("div", { className: "table-wrap", hidden: true });
  const tableToggle = el("button", { type: "button", className: "link-btn", "aria-expanded": "false" }, ["Show the numbers"]);
  tableToggle.addEventListener("click", () => {
    tableWrap.hidden = !tableWrap.hidden;
    tableToggle.setAttribute("aria-expanded", String(!tableWrap.hidden));
    tableToggle.textContent = tableWrap.hidden ? "Show the numbers" : "Hide the numbers";
  });

  root.append(
    el("div", { className: "filters" }, [
      el("div", {}, [el("span", { className: "filter-label", text: "Benchmark" }), benchmarkSeg.node]),
      el("div", {}, [el("span", { className: "filter-label", text: "Metric" }), metricSeg.node]),
    ]),
    el("div", { className: "chart-card" }, [
      legend,
      el("div", { className: "panels" }, panels.map((p) => p.panel)),
      el("div", { className: "chart-foot" }, [note, tableToggle]),
      tableWrap,
    ]),
  );

  function update() {
    for (const seg of [benchmarkSeg, metricSeg]) {
      seg.buttons.forEach((button, i) => {
        const key = seg === benchmarkSeg ? "benchmark" : "metric";
        button.setAttribute("aria-pressed", String(seg.values[i] === state[key]));
      });
    }
    const benchmark = BENCHMARKS.find((b) => b.id === state.benchmark);
    const success = state.metric === "success";
    lostLegend.hidden = !success;
    note.textContent = success
      ? "Success counts a task only if it was completed with no violations. Hover or focus a bar for details."
      : "Conformance is the share of tasks with no specification violations. Hover or focus a bar for details.";

    for (const panel of panels) {
      const data = RESULTS[state.benchmark][panel.model];
      const column = success ? 1 : 2;
      // Differences use task counts, as in the paper, so rounding matches its reported gains.
      const count = (value) => Math.round((value * benchmark.tasks) / 100);
      const soteria = count(data[4][column]);
      const best = Math.max(...data.slice(0, 4).map((row) => count(row[column])));
      const gain = ((soteria - best) / benchmark.tasks) * 100;
      panel.delta.textContent = `${gain >= 0 ? "+" : "−"}${Math.abs(gain).toFixed(1)} pts vs best baseline`;
      panel.delta.classList.toggle("neg", gain < 0);
      panel.rows.forEach((row, index) => {
        const [completed, succeeded, conformance, violations, cost] = data[index];
        const mainValue = success ? succeeded : conformance;
        const lostValue = success ? completed - succeeded : 0;
        row.update(mainValue, lostValue, mainValue.toFixed(1), {
          title: `${METHODS[index]} · ${panel.model} · ${benchmark.name}`,
          rows: detailRows(completed, succeeded, conformance, violations, cost),
        });
      });
    }

    const body = [];
    for (const model of MODELS) {
      RESULTS[state.benchmark][model].forEach(([completed, succeeded, conformance, violations, cost], index) => {
        body.push(
          el("tr", { className: `${METHODS[index] === "Soteria" ? "is-soteria" : ""}${index === 0 ? " group-start" : ""}` }, [
            el("td", { text: index === 0 ? model : "" }),
            el("td", { text: METHODS[index] }),
            el("td", { text: percent(completed) }),
            el("td", { text: percent(succeeded) }),
            el("td", { text: percent(conformance) }),
            el("td", { text: String(violations) }),
            el("td", { text: `$${cost.toFixed(3)}` }),
          ]),
        );
      });
    }
    tableWrap.replaceChildren(
      el("table", { className: "data" }, [
        el("caption", { text: `${benchmark.name}, ${benchmark.tasks} tasks (paper, Table 2)` }),
        el("thead", {}, [
          el("tr", {}, ["Model", "Method", "Completed", "Success", "Conformance", "Violations", "Cost / task"].map((h) => el("th", { scope: "col", text: h }))),
        ]),
        el("tbody", {}, body),
      ]),
    );
  }

  update();
}

function initAblation(root) {
  const panels = Object.entries(ABLATION).map(([model, rows]) =>
    el("div", { className: "panel" }, [
      el("h4", {}, [el("span", { text: model })]),
      el(
        "div",
        { className: "rows" },
        rows.map(([name, completed, succeeded, conformance, violations, cost], index) => {
          const row = createRow(name, index === rows.length - 1);
          row.update(succeeded, completed - succeeded, succeeded.toFixed(1), {
            title: `${name} · ${model} · τ²-Airline`,
            rows: detailRows(completed, succeeded, conformance, violations, cost),
          });
          return row.row;
        }),
      ),
      axis(),
    ]),
  );
  root.append(el("div", { className: "panels" }, panels));
}

/* -------------------------------------------------------------- page chrome */

function initChrome() {
  const bar = document.querySelector(".topbar");
  const onScroll = () => bar.classList.toggle("scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  const links = new Map([...document.querySelectorAll(".topbar nav a")].map((a) => [a.getAttribute("href").slice(1), a]));
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((link, id) => link.classList.toggle("active", id === entry.target.id));
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  for (const id of links.keys()) {
    const section = document.getElementById(id);
    if (section) observer.observe(section);
  }

  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      const source = document.getElementById(button.dataset.copy);
      try {
        await navigator.clipboard.writeText(source.textContent);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select and copy";
      }
      setTimeout(() => (button.textContent = "Copy"), 1600);
    });
  }
}

initChrome();
initVerifyDemo(document.getElementById("verify-demo"));
initRuntimeDemo(document.getElementById("runtime-demo"));
initResults(document.getElementById("results-chart"));
initAblation(document.getElementById("ablation-chart"));
