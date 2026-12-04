import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetGuardCache, assertChannelIdentity, ChannelMismatchError } from "../channel-guard";
import { ctx, fakePort } from "./helpers";

function channelPort(id: string, title: string) {
  return fakePort({
    execute: vi.fn(async () => ({ ok: true as const, data: { items: [{ id, snippet: { title, customUrl: "@x" } }] } })),
  });
}

beforeEach(() => __resetGuardCache());

describe("assertChannelIdentity", () => {
  it("throws ChannelMismatchError naming the actual channel", async () => {
    const port = channelPort("UCaCD9CahXqjQPiRx8ITmHOg", "Swamy Saranam");
    const err = await assertChannelIdentity(port, ctx, "UCgoviral").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChannelMismatchError);
    expect(err).toMatchObject({ expected: "UCgoviral", actual: "UCaCD9CahXqjQPiRx8ITmHOg", actualTitle: "Swamy Saranam" });
  });

  it("returns the channel when ids match, querying mine=true", async () => {
    const port = channelPort("UCgoviral", "GoViralAI");
    await expect(assertChannelIdentity(port, ctx, "UCgoviral")).resolves.toEqual({ channelId: "UCgoviral", title: "GoViralAI", handle: "@x" });
    expect(port.execute).toHaveBeenCalledWith("YOUTUBE_LIST_CHANNELS", { mine: true, part: "snippet" }, ctx);
  });

  it("caches the lookup for 10 minutes per connected account", async () => {
    const port = channelPort("UCgoviral", "GoViralAI");
    let t = 0;
    const now = () => t;
    await assertChannelIdentity(port, ctx, "UCgoviral", { now });
    t = 9 * 60_000;
    await assertChannelIdentity(port, ctx, "UCgoviral", { now });
    expect(port.execute).toHaveBeenCalledTimes(1);
    t = 11 * 60_000;
    await assertChannelIdentity(port, ctx, "UCgoviral", { now });
    expect(port.execute).toHaveBeenCalledTimes(2);
  });

  it("refuses when connectedAccountId is empty", async () => {
    const port = channelPort("UCgoviral", "GoViralAI");
    await expect(assertChannelIdentity(port, { userId: "u", connectedAccountId: "" }, "UCgoviral")).rejects.toThrow(/connectedAccountId/);
    expect(port.execute).not.toHaveBeenCalled();
  });

  it("refuses when the account owns no channel", async () => {
    const port = fakePort({ execute: vi.fn(async () => ({ ok: true as const, data: { items: [] } })) });
    await expect(assertChannelIdentity(port, ctx, "UCgoviral")).rejects.toBeInstanceOf(ChannelMismatchError);
  });
});

describe("readChannelIdentity", () => {
  it("returns the account's own channel without an expectation", async () => {
    const { readChannelIdentity } = await import("../channel-guard");
    const port = channelPort("UCgoviral", "GoViralAI");
    await expect(readChannelIdentity(port, ctx)).resolves.toEqual({ channelId: "UCgoviral", title: "GoViralAI", handle: "@x" });
  });
});
