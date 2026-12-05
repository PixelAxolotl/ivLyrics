import assert from "node:assert/strict";
import test from "node:test";
import { createFullscreenProgressBar } from "../src/features/fullscreen/fullscreenProgressBar.mjs";

const elements = node => Array.isArray(node) ? node.flatMap(elements)
  : node && typeof node === "object" && "type" in node ? [node, ...elements(node.props.children)] : [];

function renderBar({ progress = 30000, duration = 120000 } = {}) {
  const scrubs = [];
  const clears = [];
  const player = {
    data: { item: { uri: "spotify:track:one" } },
    getProgress: () => progress,
    getDuration: () => duration,
    seek(position) { scrubs.push(position); },
    addEventListener() {},
    removeEventListener() {},
  };
  const slots = [];
  const effectSlots = [];
  let cursor = 0;
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], next => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (effectSlots[index] && sameDeps(effectSlots[index].deps, deps)) return;
      effectSlots[index]?.cleanup?.();
      effectSlots[index] = { deps, cleanup: effect() };
    },
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  };
  const ProgressBar = createFullscreenProgressBar({
    react,
    getPlayer: () => player,
    getPlaybackPosition: () => ({ clearSafePlayerProgressCorrection: () => clears.push(1) }),
    getDocument: () => ({ defaultView: null }),
    timers: { setInterval: () => 0, clearInterval() {} },
  });
  let tree;
  for (let attempt = 0; attempt < 4; attempt++) {
    cursor = 0;
    tree = ProgressBar({ show: true });
  }
  const bar = elements(tree).find(node => node.props.className === "fullscreen-progress-bar");
  return { tree, bar, scrubs, clears };
}

function press(bar, key, shiftKey = false) {
  let prevented = 0;
  bar.props.onKeyDown({ key, shiftKey, preventDefault: () => prevented++ });
  assert.equal(prevented, 1, key);
}

test("the progress bar is a focusable slider with bounded keyboard seeking", () => {
  const h = renderBar();
  assert.ok(h.bar, "the timeline track renders");
  assert.equal(h.bar.props.role, "slider");
  assert.equal(h.bar.props.tabIndex, 0, "keyboard users can reach the timeline");
  assert.equal(h.bar.props["aria-valuemin"], 0);
  assert.equal(h.bar.props["aria-valuemax"], 120);
  assert.equal(h.bar.props["aria-valuenow"], 30);
  assert.equal(h.bar.props["aria-valuetext"], "0:30");
  assert.ok(h.bar.props["aria-label"], "the slider has an accessible name");

  press(h.bar, "ArrowRight");
  assert.equal(h.scrubs.at(-1), 35000);
  press(h.bar, "ArrowLeft");
  assert.equal(h.scrubs.at(-1), 25000);
  press(h.bar, "ArrowRight", true);
  assert.equal(h.scrubs.at(-1), 31000, "Shift makes fine-grained seeks");
  press(h.bar, "PageUp");
  assert.equal(h.scrubs.at(-1), 60000);
  press(h.bar, "PageDown");
  assert.equal(h.scrubs.at(-1), 0, "seeking is clamped at zero");
  press(h.bar, "Home");
  assert.equal(h.scrubs.at(-1), 0);
  press(h.bar, "End");
  assert.equal(h.scrubs.at(-1), 120000);
  assert.equal(h.clears.length, 7, "every keyboard seek clears the progress correction");
});

test("the slider ignores keys it does not own", () => {
  const h = renderBar();
  for (const key of ["Enter", " ", "Tab", "a"]) {
    let prevented = 0;
    h.bar.props.onKeyDown({ key, preventDefault: () => prevented++ });
    assert.equal(prevented, 0, key);
  }
  assert.deepEqual(h.scrubs, []);
});

test("the slider does not seek without a live duration", () => {
  const h = renderBar({ progress: 0, duration: 0 });
  assert.equal(h.bar.props["aria-valuemax"], 0);
  let prevented = 0;
  h.bar.props.onKeyDown({ key: "ArrowRight", preventDefault: () => prevented++ });
  assert.equal(prevented, 0, "an unloaded track leaves the keys to the page");
  assert.deepEqual(h.scrubs, []);
});
