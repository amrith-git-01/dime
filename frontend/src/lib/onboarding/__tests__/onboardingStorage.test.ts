import { createMMKV } from "react-native-mmkv";

import { resetMockMmkv } from "@/test-utils/mockMmkv";

import { getChecklistPersisted, setChecklistPersisted } from "../checklistStorage";

jest.mock("react-native-mmkv", () => jest.requireActual("@/test-utils/mockMmkv"));

beforeEach(resetMockMmkv);

describe("checklist storage", () => {
  it("starts empty and round-trips per user", () => {
    expect(getChecklistPersisted("a")).toEqual({
      baselined: false,
      seen: [],
      hidden: false,
      retired: false,
    });
    setChecklistPersisted("a", { baselined: true, seen: ["budget"], hidden: true, retired: false });
    expect(getChecklistPersisted("a")).toEqual({
      baselined: true,
      seen: ["budget"],
      hidden: true,
      retired: false,
    });
    expect(getChecklistPersisted("b").baselined).toBe(false);
  });

  it("drops unknown item ids and survives unreadable data", () => {
    const store = createMMKV({ id: "dime-onboarding" });
    store.set("checklist.state.v1:a", JSON.stringify({ baselined: true, seen: ["budget", "nope", 3] }));
    expect(getChecklistPersisted("a").seen).toEqual(["budget"]);
    store.set("checklist.state.v1:a", "{not json");
    expect(getChecklistPersisted("a").baselined).toBe(false);
  });
});
