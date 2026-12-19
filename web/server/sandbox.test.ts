import { describe, expect, it } from "vitest";
import { handleSandbox } from "./sandbox";

const buyer = "GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y";

/** Input checks that run before any key is read or network call is made. */
describe("sandbox desk requests", () => {
  it("needs a valid G or C address", async () => {
    expect((await handleSandbox({ action: "send-kusd", address: "GNOTANADDRESS" })).status).toBe(400);
    expect((await handleSandbox({ action: "send-kusd" })).status).toBe(400);
    expect((await handleSandbox(null)).status).toBe(400);
  });

  it("rejects unknown actions", async () => {
    expect((await handleSandbox({ action: "mint-a-million", address: buyer })).status).toBe(400);
  });

  it("checks the company name and country before registering a test buyer", async () => {
    expect((await handleSandbox({ action: "onboard-buyer", address: buyer, name: "x" })).status).toBe(400);
    expect((await handleSandbox({ action: "onboard-buyer", address: buyer, name: "y".repeat(61) })).status).toBe(400);
    expect((await handleSandbox({ action: "onboard-buyer", address: buyer, name: "Apapa Foods", country: "ZZ" })).status).toBe(400);
  });
});
