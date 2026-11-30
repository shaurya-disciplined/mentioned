import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { TextField } from "./field";
import { DEMO_LONG_TEXT_MAX, DEMO_SHORT_TEXT_MAX } from "./limits";

function Harness({ multiline = false, start = "" }: { multiline?: boolean; start?: string }) {
  const [value, setValue] = useState(start);
  return <TextField id="t" label="Notes" value={value} onChange={setValue} multiline={multiline} />;
}

describe("TextField demo limit", () => {
  it("caps a one-line box and says why", async () => {
    render(<Harness start={"a".repeat(DEMO_SHORT_TEXT_MAX - 2)} />);
    const box = screen.getByLabelText("Notes");
    expect(box).toHaveAttribute("maxLength", String(DEMO_SHORT_TEXT_MAX));
    expect(screen.queryByRole("status")).toBeNull();
    await userEvent.type(box, "bcdef");
    expect((box as HTMLInputElement).value).toHaveLength(DEMO_SHORT_TEXT_MAX);
    expect(screen.getByRole("status")).toHaveTextContent(/Demo limit: 100 characters/);
  });

  it("gives a multi-line box the longer limit", () => {
    render(<Harness multiline />);
    expect(screen.getByLabelText("Notes")).toHaveAttribute("maxLength", String(DEMO_LONG_TEXT_MAX));
  });
});
