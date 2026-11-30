import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { tellSessionStore } from "../screens/body/tell-session";
import { freshStore, renderScreen } from "../screens/test-utils";
import { ChatLayout } from "./chat-layout";

afterEach(() => tellSessionStore.reset());

async function open() {
  const store = await freshStore();
  renderScreen(
    <ChatLayout section="body" onSection={() => undefined}>
      {() => <main />}
    </ChatLayout>,
    { store, path: "/tell" },
  );
  return userEvent.setup();
}

describe("new chat", () => {
  it("asks before throwing away words that are not saved", async () => {
    tellSessionStore.write({ ...tellSessionStore.empty(), turns: [{ role: "user", text: "Sir mein dard hai" }] });
    const user = await open();
    await user.click(screen.getAllByRole("button", { name: /New chat/ })[0] as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Start a new chat?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(tellSessionStore.read().turns).toHaveLength(1);

    await user.click(screen.getAllByRole("button", { name: /New chat/ })[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Throw away" }));
    expect(tellSessionStore.read().turns).toHaveLength(0);
  });

  it("starts straight away when nothing would be lost", async () => {
    const user = await open();
    await user.click(screen.getAllByRole("button", { name: /New chat/ })[0] as HTMLElement);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
