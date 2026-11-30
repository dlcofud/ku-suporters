import { describe, expect, it } from "vitest";
import { content } from "../src/index.js";

describe("카메라 높이 · 움직임", () => {
  it("찍는 법 글에서 읽는다", () => {
    expect(content.camFromText("휴대폰을 책상 위에서 내려다보게 들고 천천히 다가가요", "close_up")).toEqual({ angle: "top", move: "push_in" });
    expect(content.camFromText("아래에서 올려다보며 고정", "medium")).toEqual({ angle: "low", move: "still" });
    expect(content.camFromText("옆에서 걸으며 따라가요", "medium")).toEqual({ angle: "side", move: "follow" });
    expect(content.camFromText("방을 오른쪽으로 훑어요", "wide").move).toBe("pan_right");
  });
  it("글이 없으면 구도에 맞는 기본값", () => {
    expect(content.camFromText(undefined, "pov_hands")).toEqual({ angle: "top", move: "still" });
    expect(content.camFromText("", "close_up").move).toBe("push_in");
    expect(content.camFromText("", "wide").move).toBe("pan_right");
    expect(content.camFromText("", "selfie")).toEqual({ angle: "eye", move: "still" });
  });
});
