import {
  computeReelLayout,
  getSegmentFill,
  isReelAnimating,
  nextIndex,
  prevIndex,
  REEL_CARD_HEIGHT,
  REEL_CARD_WIDTH,
  REEL_CHROME_HEIGHT,
  reelChromeHeight,
  REEL_MIN_CARD_HEIGHT,
  REEL_MIN_SCALE,
  REEL_SCENE_COUNT,
  REEL_SCENES,
  reelAccessibilityLabel,
  resolveSegmentJump,
  shouldAutoAdvance,
  wrapIndex,
  type ReelRunInputs,
} from "../reelLogic";

const RUNNING: ReelRunInputs = {
  appActive: true,
  screenFocused: true,
  externalPause: false,
  held: false,
  reduceMotion: false,
  screenReader: false,
};

describe("scene list", () => {
  it("has six scenes with the agreed captions, in order", () => {
    expect(REEL_SCENE_COUNT).toBe(6);
    expect(REEL_SCENES.map((scene) => scene.caption)).toEqual([
      "Just say it",
      "Snap the receipt",
      "Add it in seconds",
      "Know what's left",
      "See where it went",
      "Ask anything",
    ]);
  });

  it("lists the scene ids in the agreed order, each once", () => {
    expect(REEL_SCENES.map((scene) => scene.id)).toEqual([
      "voice",
      "receipt",
      "quickAdd",
      "budget",
      "insights",
      "askAi",
    ]);
  });
});

describe("index math", () => {
  it("advances and wraps from the last scene to the first", () => {
    expect(nextIndex(0)).toBe(1);
    expect(nextIndex(4)).toBe(5);
    expect(nextIndex(5)).toBe(0);
  });

  it("goes back and wraps from the first scene to the last", () => {
    expect(prevIndex(3)).toBe(2);
    expect(prevIndex(0)).toBe(5);
  });

  it("wraps arbitrary integers into range", () => {
    expect(wrapIndex(-1)).toBe(5);
    expect(wrapIndex(-7)).toBe(5);
    expect(wrapIndex(6)).toBe(0);
    expect(wrapIndex(13)).toBe(1);
    expect(wrapIndex(2, 0)).toBe(0);
  });

  it("a full lap of next returns to the start", () => {
    let index = 2;
    for (let i = 0; i < REEL_SCENE_COUNT; i += 1) {
      index = nextIndex(index);
    }
    expect(index).toBe(2);
  });
});

describe("segment jump", () => {
  it("jumps to any scene in range", () => {
    expect(resolveSegmentJump(4, 0)).toBe(4);
    expect(resolveSegmentJump(0, 3)).toBe(0);
  });

  it("keeps the current scene for out-of-range or non-integer targets", () => {
    expect(resolveSegmentJump(-1, 2)).toBe(2);
    expect(resolveSegmentJump(6, 2)).toBe(2);
    expect(resolveSegmentJump(1.5, 2)).toBe(2);
    expect(resolveSegmentJump(Number.NaN, 2)).toBe(2);
  });
});

describe("pause conditions", () => {
  it("animates and auto-advances when nothing blocks it", () => {
    expect(isReelAnimating(RUNNING)).toBe(true);
    expect(shouldAutoAdvance(RUNNING)).toBe(true);
  });

  it.each([
    ["the app is in the background", { appActive: false }],
    ["the screen is not focused", { screenFocused: false }],
    ["Google sign-in is in progress", { externalPause: true }],
    ["the user is holding the card", { held: true }],
  ] as const)("pauses when %s", (_name, override) => {
    const inputs = { ...RUNNING, ...override };
    expect(isReelAnimating(inputs)).toBe(false);
    expect(shouldAutoAdvance(inputs)).toBe(false);
  });

  it("reduced motion never animates or auto-advances", () => {
    const inputs = { ...RUNNING, reduceMotion: true };
    expect(isReelAnimating(inputs)).toBe(false);
    expect(shouldAutoAdvance(inputs)).toBe(false);
  });

  it("a screen reader keeps the animations but stops auto-advance", () => {
    const inputs = { ...RUNNING, screenReader: true };
    expect(isReelAnimating(inputs)).toBe(true);
    expect(shouldAutoAdvance(inputs)).toBe(false);
  });
});

describe("segment fill", () => {
  it("fills past, runs the active one and empties the rest", () => {
    expect(getSegmentFill(0, 2, false, "playing")).toBe("full");
    expect(getSegmentFill(1, 2, false, "playing")).toBe("full");
    expect(getSegmentFill(2, 2, false, "playing")).toBe("live");
    expect(getSegmentFill(3, 2, false, "playing")).toBe("empty");
  });

  it("completes the active segment while the scene is leaving", () => {
    expect(getSegmentFill(1, 2, false, "exiting")).toBe("full");
    expect(getSegmentFill(2, 2, false, "exiting")).toBe("full");
    expect(getSegmentFill(3, 2, false, "exiting")).toBe("empty");
  });

  it("with reduced motion only the active segment is filled", () => {
    expect(getSegmentFill(0, 2, true, "playing")).toBe("empty");
    expect(getSegmentFill(2, 2, true, "playing")).toBe("full");
    expect(getSegmentFill(5, 2, true, "playing")).toBe("empty");
  });
});

describe("accessibility label", () => {
  it("names the feature preview, its caption and the position", () => {
    expect(reelAccessibilityLabel(0)).toBe(
      "Feature preview, Just say it, 1 of 6",
    );
    expect(reelAccessibilityLabel(5)).toBe(
      "Feature preview, Ask anything, 6 of 6",
    );
  });

  it("wraps an out-of-range index", () => {
    expect(reelAccessibilityLabel(6)).toBe(
      "Feature preview, Just say it, 1 of 6",
    );
  });
});

describe("layout fitting", () => {
  it("reserves the caption (16 + 29), the progress bar (10 + 16) and the chevron row (8 + 32) under the card", () => {
    expect(REEL_CHROME_HEIGHT).toBe(16 + 29 + 10 + 16 + 8 + 32);
  });

  it("uses full size when there is plenty of room", () => {
    const layout = computeReelLayout(328, REEL_CARD_HEIGHT + REEL_CHROME_HEIGHT + 80);
    expect(layout.visible).toBe(true);
    expect(layout.scale).toBe(1);
    expect(layout.width).toBe(328);
    expect(layout.height).toBe(REEL_CARD_HEIGHT);
  });

  it("makes the card as wide as the column, even wider than the design card", () => {
    expect(computeReelLayout(400, 700).width).toBe(400);
    expect(computeReelLayout(400, 700).scale).toBe(1);
  });

  it("scales the card down to the room left after the chrome", () => {
    const room = 200;
    const layout = computeReelLayout(328, room + REEL_CHROME_HEIGHT);
    expect(layout.visible).toBe(true);
    expect(layout.height).toBeCloseTo(room, 5);
    expect(layout.scale).toBeCloseTo(room / REEL_CARD_HEIGHT, 5);
  });

  it("scales for narrow screens too", () => {
    const layout = computeReelLayout(288, 600);
    expect(layout.scale).toBeCloseTo(288 / REEL_CARD_WIDTH, 5);
    expect(layout.width).toBe(288);
    expect(layout.height).toBeCloseTo(REEL_CARD_HEIGHT * (288 / REEL_CARD_WIDTH), 5);
  });

  it("never goes below the minimum scale, and never draws taller than its room", () => {
    const room = REEL_MIN_CARD_HEIGHT;
    const layout = computeReelLayout(328, room + REEL_CHROME_HEIGHT);
    expect(layout.visible).toBe(true);
    expect(layout.scale).toBeGreaterThanOrEqual(REEL_MIN_SCALE);
    expect(layout.height).toBeLessThanOrEqual(room);
    // A very narrow column hits the floor itself, still within the room.
    const narrow = computeReelLayout(100, 700);
    expect(narrow.scale).toBe(REEL_MIN_SCALE);
    expect(narrow.height).toBeLessThanOrEqual(700 - REEL_CHROME_HEIGHT);
  });

  it("hides below the height of the card at the minimum scale", () => {
    expect(REEL_MIN_CARD_HEIGHT).toBe(146);
    expect(computeReelLayout(328, 130 + REEL_CHROME_HEIGHT).visible).toBe(false);
    expect(
      computeReelLayout(328, REEL_MIN_CARD_HEIGHT - 1 + REEL_CHROME_HEIGHT).visible,
    ).toBe(false);
  });

  it("hides when almost no room is left", () => {
    expect(computeReelLayout(328, 100 + REEL_CHROME_HEIGHT).visible).toBe(false);
    expect(computeReelLayout(328, 0).visible).toBe(false);
    expect(computeReelLayout(0, 700).visible).toBe(false);
  });
});

describe("chrome height follows the font scale", () => {
  it("is the old fixed height at 1.2x and never smaller at 1x", () => {
    expect(reelChromeHeight(1.2)).toBe(REEL_CHROME_HEIGHT);
    expect(reelChromeHeight(1)).toBeLessThan(REEL_CHROME_HEIGHT);
  });

  it("reserves two caption lines once the scale is large, capped at 1.5x", () => {
    expect(reelChromeHeight(2)).toBe(16 + 72 + 10 + 16 + 8 + 32);
    expect(reelChromeHeight(3)).toBe(reelChromeHeight(2));
    expect(reelChromeHeight(1.6)).toBeGreaterThan(reelChromeHeight(1.3));
  });

  it("gives the card less room at a large scale, or hides the reel", () => {
    const normal = computeReelLayout(328, 420, 1);
    const large = computeReelLayout(328, 420, 2);
    expect(large.height).toBeLessThanOrEqual(normal.height);
    expect(computeReelLayout(328, 200, 2).visible).toBe(false);
  });
});
